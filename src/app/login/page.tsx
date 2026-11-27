import { Suspense } from 'react'
import { LoginForm } from './login-form'

export default function LoginPage(props: PageProps<'/login'>) {
  return (
    <main className="mx-auto mt-32 w-full max-w-sm px-4">
      <h1 className="mb-6 text-xl font-semibold">登录</h1>
      <Suspense fallback={null}>
        <Form searchParams={props.searchParams} />
      </Suspense>
    </main>
  )
}

async function Form({ searchParams }: { searchParams: PageProps<'/login'>['searchParams'] }) {
  const { error } = await searchParams
  return <LoginForm linkError={error === 'link'} />
}
