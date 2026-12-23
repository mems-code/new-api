package controller

// Desktop browser authorization for the GourdChat desktop client.
//
// The desktop app opens /desktop/authorize in the system browser. After the
// user confirms there, the web console calls DesktopAuthorize with its own
// dashboard session and receives a one-time code, which the browser hands to
// the app through a loopback redirect. The app then calls DesktopToken with
// the PKCE verifier and receives an independent login session, in the same
// response format as password login.

import (
	"crypto/sha256"
	"crypto/subtle"
	"encoding/base64"
	"errors"
	"net/http"
	"strconv"
	"strings"
	"time"
	"unicode"

	"github.com/MoeForge/moego/regexp"
	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/logger"
	"github.com/QuantumNous/new-api/middleware"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/service"
	"github.com/gin-gonic/gin"
)

const (
	desktopAuthorizeTTL       = 2 * time.Minute
	desktopLoginMethod        = "desktop"
	desktopDeviceNameMaxRunes = 64
	desktopAuthCodeMaxLength  = 128
	desktopVerifierMinLength  = 43
	desktopVerifierMaxLength  = 128

	desktopInvalidRequestKey = "Invalid desktop authorization request"
	desktopInvalidCodeKey    = "Authorization code is invalid or expired"
)

var (
	desktopRedirectURIPattern = regexp.MustCompile(`^http://127\.0\.0\.1:([0-9]{4,5})/callback$`)
	desktopChallengePattern   = regexp.MustCompile(`^[A-Za-z0-9_-]{43}$`)
	desktopVerifierPattern    = regexp.MustCompile(`^[A-Za-z0-9._~-]+$`)
)

type desktopAuthorizeRequest struct {
	RedirectURI         string `json:"redirect_uri"`
	CodeChallenge       string `json:"code_challenge"`
	CodeChallengeMethod string `json:"code_challenge_method"`
	DeviceName          string `json:"device_name"`
}

type desktopTokenRequest struct {
	Code         string `json:"code"`
	CodeVerifier string `json:"code_verifier"`
	RedirectURI  string `json:"redirect_uri"`
}

type desktopAuthorizePayload struct {
	AuthVersion   int64  `json:"auth_version"`
	CodeChallenge string `json:"code_challenge"`
	RedirectURI   string `json:"redirect_uri"`
	DeviceName    string `json:"device_name"`
}

// validDesktopRedirectURI accepts only http://127.0.0.1:<1024-65535>/callback.
// localhost is rejected so a hosts file entry cannot redirect the code.
func validDesktopRedirectURI(uri string) bool {
	match := desktopRedirectURIPattern.FindStringSubmatch(uri)
	if match == nil {
		return false
	}
	port, err := strconv.Atoi(match[1])
	return err == nil && port >= 1024 && port <= 65535 && strconv.Itoa(port) == match[1]
}

// DesktopAuthorize issues a one-time desktop authorization code for the
// signed-in web console user. Only browser dashboard sessions may call it.
func DesktopAuthorize(c *gin.Context) {
	identity, ok := middleware.GetSessionAuthIdentity(c)
	if !ok || strings.HasPrefix(identity.SessionID, "pat:") {
		c.JSON(http.StatusUnauthorized, gin.H{"success": false, "code": "AUTH_UNAUTHORIZED", "message": http.StatusText(http.StatusUnauthorized)})
		return
	}
	var request desktopAuthorizeRequest
	if err := common.DecodeJson(c.Request.Body, &request); err != nil {
		common.ApiErrorT(c, desktopInvalidRequestKey)
		return
	}
	if !validDesktopRedirectURI(request.RedirectURI) || request.CodeChallengeMethod != "S256" || !desktopChallengePattern.MatchString(request.CodeChallenge) {
		common.ApiErrorT(c, desktopInvalidRequestKey)
		return
	}

	// The device name is only displayed in the login session list.
	var deviceName strings.Builder
	runes := 0
	for _, r := range strings.TrimSpace(strings.ToValidUTF8(request.DeviceName, "")) {
		if runes >= desktopDeviceNameMaxRunes {
			break
		}
		if unicode.IsControl(r) {
			continue
		}
		deviceName.WriteRune(r)
		runes++
	}

	payload, err := common.Marshal(desktopAuthorizePayload{
		AuthVersion:   identity.UserAuthVersion,
		CodeChallenge: request.CodeChallenge,
		RedirectURI:   request.RedirectURI,
		DeviceName:    strings.TrimSpace(deviceName.String()),
	})
	if err != nil {
		common.ApiError(c, err)
		return
	}
	code, _, err := model.CreateAuthFlow(model.AuthFlowCreate{
		Purpose:   model.AuthFlowPurposeDesktopAuthorize,
		UserId:    identity.UserID,
		SessionId: identity.SessionID,
		Payload:   string(payload),
		ExpiresAt: time.Now().Add(desktopAuthorizeTTL),
	})
	if err != nil {
		logger.LogError(c.Request.Context(), common.LogText("desktop authorization flow creation failed: %v", err))
		common.ApiErrorT(c, desktopInvalidRequestKey)
		return
	}
	setAuthNoStore(c)
	common.ApiSuccess(c, gin.H{"code": code})
}

// DesktopToken exchanges a desktop authorization code and its PKCE verifier
// for a new login session. Every failure returns the same message so the
// response does not reveal why a code was rejected.
func DesktopToken(c *gin.Context) {
	var request desktopTokenRequest
	if err := common.DecodeJson(c.Request.Body, &request); err != nil {
		common.ApiErrorT(c, desktopInvalidCodeKey)
		return
	}
	if request.Code == "" || len(request.Code) > desktopAuthCodeMaxLength ||
		len(request.CodeVerifier) < desktopVerifierMinLength || len(request.CodeVerifier) > desktopVerifierMaxLength ||
		!desktopVerifierPattern.MatchString(request.CodeVerifier) || !validDesktopRedirectURI(request.RedirectURI) {
		common.ApiErrorT(c, desktopInvalidCodeKey)
		return
	}

	// Consume before verifying, so a wrong verifier or redirect URI also
	// burns the code instead of leaving it open for further guesses.
	flow, err := model.ConsumeAuthFlow(request.Code, model.AuthFlowMatch{Purpose: model.AuthFlowPurposeDesktopAuthorize})
	if err != nil {
		if !errors.Is(err, model.ErrAuthFlowInvalid) && !errors.Is(err, model.ErrAuthFlowExpired) && !errors.Is(err, model.ErrAuthFlowConsumed) {
			logger.LogError(c.Request.Context(), common.LogText("desktop authorization code consumption failed: %v", err))
		}
		common.ApiErrorT(c, desktopInvalidCodeKey)
		return
	}
	var payload desktopAuthorizePayload
	if err := common.UnmarshalJsonStr(flow.Payload, &payload); err != nil || flow.UserId <= 0 {
		common.ApiErrorT(c, desktopInvalidCodeKey)
		return
	}
	verifierSum := sha256.Sum256([]byte(request.CodeVerifier))
	challenge := base64.RawURLEncoding.EncodeToString(verifierSum[:])
	if subtle.ConstantTimeCompare([]byte(challenge), []byte(payload.CodeChallenge)) != 1 || request.RedirectURI != payload.RedirectURI {
		common.ApiErrorT(c, desktopInvalidCodeKey)
		return
	}

	userAgent := "GourdChat Desktop"
	if payload.DeviceName != "" {
		userAgent += " (" + payload.DeviceName + ")"
	}
	if ua := c.Request.UserAgent(); ua != "" {
		userAgent += "; " + ua
	}
	bundle, err := service.CreateLoginSessionAtAuthVersion(flow.UserId, payload.AuthVersion, desktopLoginMethod, c.ClientIP(), userAgent)
	if err != nil {
		if errors.Is(err, service.ErrLoginSessionInvalid) || errors.Is(err, service.ErrLoginSessionRevoked) {
			common.ApiErrorT(c, desktopInvalidCodeKey)
			return
		}
		writeAuthSessionError(c, err)
		return
	}
	user, err := model.GetUserById(flow.UserId, false)
	if err != nil {
		_, _ = model.RevokeUserSession(flow.UserId, bundle.Session.SID, "token_issue_failed")
		writeAuthSessionError(c, err)
		return
	}
	writeLoginResponse(c, user, bundle)
}
