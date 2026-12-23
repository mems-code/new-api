package controller

import (
	"crypto/sha256"
	"encoding/base64"
	"maps"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/service"
	"github.com/gin-gonic/gin"
	"github.com/glebarez/sqlite"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"gorm.io/gorm"
)

const (
	desktopTestVerifier = "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk"
	desktopTestRedirect = "http://127.0.0.1:53682/callback"
)

type desktopTestResponse struct {
	Success    bool   `json:"success"`
	MessageKey string `json:"message_key"`
	Data       struct {
		Code        string `json:"code"`
		AccessToken string `json:"access_token"`
		Session     struct {
			SID         string `json:"sid"`
			LoginMethod string `json:"login_method"`
		} `json:"session"`
	} `json:"data"`
}

// desktopAuthDialects lists the primary databases the desktop exchange must
// work on; MySQL and PostgreSQL run when their DSN variables are set.
var desktopAuthDialects = []struct{ kind, env string }{{"sqlite", ""}, {"mysql", "TEST_MYSQL_DSN"}, {"postgres", "TEST_POSTGRES_DSN"}}

func setupDesktopAuthTest(t *testing.T, kind, env string) (*gorm.DB, *model.User, service.AuthIdentity) {
	t.Helper()
	if env != "" && os.Getenv(env) == "" {
		t.Skip("set " + env + " to run this database")
	}
	previousDB, previousLogDB := model.DB, model.LOG_DB
	previousRedis, previousSecret := common.RedisEnabled, common.SessionSecret
	t.Cleanup(func() {
		model.DB, model.LOG_DB = previousDB, previousLogDB
		common.RedisEnabled, common.SessionSecret = previousRedis, previousSecret
	})
	// SQLite stays in memory: the shared file-backed fixture cannot delete its
	// database file on Windows while the pool still holds it.
	var db *gorm.DB
	if kind == "sqlite" {
		var err error
		db, err = gorm.Open(sqlite.Open(":memory:"), &gorm.Config{})
		require.NoError(t, err)
		require.NoError(t, db.AutoMigrate(&model.User{}))
		model.DB, model.LOG_DB = db, db
		common.RedisEnabled = false
	} else {
		db = modelManagementDB(t, kind, os.Getenv(env))
	}
	require.NoError(t, db.AutoMigrate(&model.UserSession{}, &model.AuthFlow{}, &model.Log{}))
	common.SessionSecret = "desktop-auth-test-secret"
	gin.SetMode(gin.TestMode)

	user := &model.User{
		Username: "desktop-auth-user", Password: "unused", Role: common.RoleCommonUser,
		Status: common.UserStatusEnabled, Group: "default", AuthVersion: 1,
	}
	require.NoError(t, db.Create(user).Error)
	web, err := service.CreateLoginSession(user.Id, "password", "127.0.0.1", "browser")
	require.NoError(t, err)
	identity := service.AuthIdentity{UserID: user.Id, SessionID: web.Session.SID, UserAuthVersion: 1, SessionVersion: 1}
	return db, user, identity
}

func desktopRequest(t *testing.T, path string, payload any, identity *service.AuthIdentity, handler gin.HandlerFunc) (*httptest.ResponseRecorder, desktopTestResponse) {
	t.Helper()
	body, err := common.Marshal(payload)
	require.NoError(t, err)
	recorder := httptest.NewRecorder()
	c, _ := gin.CreateTestContext(recorder)
	c.Request = httptest.NewRequest(http.MethodPost, path, strings.NewReader(string(body)))
	c.Request.Header.Set("Content-Type", "application/json")
	c.Request.Header.Set("User-Agent", "gourdchat-test")
	if identity != nil {
		c.Set("id", identity.UserID)
		c.Set("session_id", identity.SessionID)
		c.Set("auth_version", identity.UserAuthVersion)
		c.Set("session_version", identity.SessionVersion)
	}
	handler(c)
	var response desktopTestResponse
	require.NoError(t, common.Unmarshal(recorder.Body.Bytes(), &response))
	return recorder, response
}

func desktopAuthorizeCode(t *testing.T, identity service.AuthIdentity) string {
	t.Helper()
	sum := sha256.Sum256([]byte(desktopTestVerifier))
	_, response := desktopRequest(t, "/api/user/desktop/authorize", map[string]string{
		"redirect_uri":          desktopTestRedirect,
		"code_challenge":        base64.RawURLEncoding.EncodeToString(sum[:]),
		"code_challenge_method": "S256",
		"device_name":           "  Workstation\n01  ",
	}, &identity, DesktopAuthorize)
	require.True(t, response.Success)
	require.NotEmpty(t, response.Data.Code)
	return response.Data.Code
}

func desktopExchange(t *testing.T, code, verifier, redirect string) (*httptest.ResponseRecorder, desktopTestResponse) {
	t.Helper()
	return desktopRequest(t, "/api/user/desktop/token", map[string]string{
		"code": code, "code_verifier": verifier, "redirect_uri": redirect,
	}, nil, DesktopToken)
}

func TestValidDesktopRedirectURI(t *testing.T) {
	cases := map[string]bool{
		"http://127.0.0.1:1024/callback":     true,
		"http://127.0.0.1:65535/callback":    true,
		"http://127.0.0.1:1023/callback":     false,
		"http://127.0.0.1:65536/callback":    false,
		"http://127.0.0.1:01024/callback":    false,
		"http://localhost:53682/callback":    false,
		"https://127.0.0.1:53682/callback":   false,
		"http://127.0.0.1:53682/callback/":   false,
		"http://127.0.0.1:53682/callback?a":  false,
		"http://127.0.0.1@evil.com/callback": false,
		"http://127.0.0.1:53682":             false,
	}
	for uri, want := range cases {
		assert.Equal(t, want, validDesktopRedirectURI(uri), uri)
	}
}

func TestDesktopAuthorizeExchangesOnceForDesktopSession(t *testing.T) {
	for _, dialect := range desktopAuthDialects {
		t.Run(dialect.kind, func(t *testing.T) {
			db, user, identity := setupDesktopAuthTest(t, dialect.kind, dialect.env)
			code := desktopAuthorizeCode(t, identity)

			recorder, response := desktopExchange(t, code, desktopTestVerifier, desktopTestRedirect)
			require.True(t, response.Success, recorder.Body.String())
			assert.NotEmpty(t, response.Data.AccessToken)
			assert.Equal(t, "desktop", response.Data.Session.LoginMethod)
			assert.Contains(t, recorder.Header().Get("Set-Cookie"), "new_api_refresh=")
			assert.Equal(t, "no-store", recorder.Header().Get("Cache-Control"))

			var session model.UserSession
			require.NoError(t, db.Where("sid = ?", response.Data.Session.SID).First(&session).Error)
			assert.Equal(t, user.Id, session.UserID)
			assert.Equal(t, "GourdChat Desktop (Workstation01); gourdchat-test", session.UserAgent)

			_, replay := desktopExchange(t, code, desktopTestVerifier, desktopTestRedirect)
			assert.False(t, replay.Success)
			assert.Equal(t, desktopInvalidCodeKey, replay.MessageKey)
		})
	}
}

func TestDesktopTokenRejectsMismatchAndBurnsCode(t *testing.T) {
	for _, dialect := range desktopAuthDialects {
		t.Run(dialect.kind, func(t *testing.T) {
			_, _, identity := setupDesktopAuthTest(t, dialect.kind, dialect.env)
			wrongVerifier := strings.Repeat("a", 43)

			cases := []struct {
				name     string
				verifier string
				redirect string
			}{
				{"pkce mismatch", wrongVerifier, desktopTestRedirect},
				{"redirect mismatch", desktopTestVerifier, "http://127.0.0.1:53683/callback"},
			}
			for _, tc := range cases {
				t.Run(tc.name, func(t *testing.T) {
					code := desktopAuthorizeCode(t, identity)
					_, response := desktopExchange(t, code, tc.verifier, tc.redirect)
					assert.False(t, response.Success)
					assert.Equal(t, desktopInvalidCodeKey, response.MessageKey)

					_, retry := desktopExchange(t, code, desktopTestVerifier, desktopTestRedirect)
					assert.False(t, retry.Success, "a failed exchange must consume the code")
				})
			}
		})
	}
}

func TestDesktopTokenRejectsExpiredAndRevokedAuthorization(t *testing.T) {
	for _, dialect := range desktopAuthDialects {
		t.Run(dialect.kind, func(t *testing.T) {
			db, user, identity := setupDesktopAuthTest(t, dialect.kind, dialect.env)

			expired := desktopAuthorizeCode(t, identity)
			require.NoError(t, db.Model(&model.AuthFlow{}).Where("purpose = ?", model.AuthFlowPurposeDesktopAuthorize).
				Update("expires_at", time.Now().Add(-time.Second)).Error)
			_, response := desktopExchange(t, expired, desktopTestVerifier, desktopTestRedirect)
			assert.False(t, response.Success)
			assert.Equal(t, desktopInvalidCodeKey, response.MessageKey)

			// A password change or forced logout after authorization bumps auth_version.
			revoked := desktopAuthorizeCode(t, identity)
			require.NoError(t, db.Model(&model.User{}).Where("id = ?", user.Id).Update("auth_version", 2).Error)
			_, response = desktopExchange(t, revoked, desktopTestVerifier, desktopTestRedirect)
			assert.False(t, response.Success)
			assert.Equal(t, desktopInvalidCodeKey, response.MessageKey)
		})
	}
}

func TestDesktopAuthorizeRejectsInvalidRequests(t *testing.T) {
	for _, dialect := range desktopAuthDialects {
		t.Run(dialect.kind, func(t *testing.T) {
			_, _, identity := setupDesktopAuthTest(t, dialect.kind, dialect.env)
			sum := sha256.Sum256([]byte(desktopTestVerifier))
			valid := map[string]string{
				"redirect_uri":          desktopTestRedirect,
				"code_challenge":        base64.RawURLEncoding.EncodeToString(sum[:]),
				"code_challenge_method": "S256",
			}
			with := func(key, value string) map[string]string {
				copied := map[string]string{}
				maps.Copy(copied, valid)
				copied[key] = value
				return copied
			}

			for name, payload := range map[string]map[string]string{
				"localhost redirect": with("redirect_uri", "http://localhost:53682/callback"),
				"plain method":       with("code_challenge_method", "plain"),
				"short challenge":    with("code_challenge", "abc"),
			} {
				_, response := desktopRequest(t, "/api/user/desktop/authorize", payload, &identity, DesktopAuthorize)
				assert.False(t, response.Success, name)
				assert.Equal(t, desktopInvalidRequestKey, response.MessageKey, name)
			}

			pat := service.AuthIdentity{UserID: identity.UserID, SessionID: "pat:1", UserAuthVersion: 1, SessionVersion: 1}
			recorder, _ := desktopRequest(t, "/api/user/desktop/authorize", valid, &pat, DesktopAuthorize)
			assert.Equal(t, http.StatusUnauthorized, recorder.Code)
			recorder, _ = desktopRequest(t, "/api/user/desktop/authorize", valid, nil, DesktopAuthorize)
			assert.Equal(t, http.StatusUnauthorized, recorder.Code)
		})
	}
}
