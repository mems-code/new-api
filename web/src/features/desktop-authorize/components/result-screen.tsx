/*
Copyright (C) 2023-2026 QuantumNous

This program is free software: you can redistribute it and/or modify
it under the terms of the GNU Affero General Public License as
published by the Free Software Foundation, either version 3 of the
License, or (at your option) any later version.

This program is distributed in the hope that it will be useful,
but WITHOUT ANY WARRANTY; without even the implied warranty of
MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the
GNU Affero General Public License for more details.

You should have received a copy of the GNU Affero General Public License
along with this program. If not, see <https://www.gnu.org/licenses/>.

For commercial licensing, please contact support@quantumnous.com
*/
import { AuthLayout } from '@/features/auth/auth-layout'

type ResultScreenProps = {
  icon: React.ReactNode
  title: string
  description: string
}

export function ResultScreen(props: ResultScreenProps) {
  return (
    <AuthLayout>
      <div className='flex flex-col items-center space-y-4 text-center'>
        <div className='bg-muted flex h-16 w-16 items-center justify-center rounded-2xl'>
          {props.icon}
        </div>
        <h2 className='text-2xl font-semibold tracking-tight'>{props.title}</h2>
        <p className='text-muted-foreground text-sm sm:text-base'>
          {props.description}
        </p>
      </div>
    </AuthLayout>
  )
}
