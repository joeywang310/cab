import { LoginForm } from './login-form'

export default function LoginPage() {
  return (
    <main className="mx-auto mt-32 w-full max-w-sm px-4">
      <h1 className="mb-6 text-xl font-semibold">登录</h1>
      <LoginForm />
    </main>
  )
}
