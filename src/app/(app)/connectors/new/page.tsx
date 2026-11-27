import { ConnectorForm } from '../connector-form'

// 单项能力测试会真实调用一次厂商接口（出图可能 30–60 秒）
export const maxDuration = 300

export default function NewConnectorPage() {
  return (
    <div className="max-w-2xl">
      <h1 className="mb-6 text-xl font-semibold">新建连接器</h1>
      <ConnectorForm />
    </div>
  )
}
