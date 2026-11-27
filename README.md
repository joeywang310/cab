# 内容工坊

AI 生成图片、视频，整理后手动发布到小红书、抖音、B站。Next.js + Supabase + Cloudflare R2，部署在 Vercel。

功能：AI 连接器管理、模版提示词、单张生成、人物（脸模，参考图保持长相一致）、套图（AI 规划分镜后批量生成）、图库和打包下载。

## 本地启动

1. 在 Supabase 新建项目，SQL Editor 里依次执行 `supabase/migrations/*.sql`
2. Supabase → Authentication → URL Configuration：
   - Site URL 填 `http://localhost:3000`（上线后改成 Vercel 域名）
   - Redirect URLs 加上 `http://localhost:3000/auth/callback` 和 `https://<你的域名>/auth/callback`
3. `cp .env.example .env.local` 并填写；`CONNECTOR_ENCRYPTION_KEY` 生成一次后不要再改，否则已保存的 API Key 无法解密
4. Supabase → Authentication → Users → Add user，用 `OWNER_EMAIL` 和你想设的密码建一个账号，勾上 Auto Confirm User。这是系统唯一能登录的账号
5. `pnpm install && pnpm dev`，用上一步的账号密码登录（账号填邮箱，或邮箱 @ 前面那部分）
6. 到 Authentication → Sign In / Providers 关闭 "Allow new users to sign up"

## 配置 Cloudflare R2

1. R2 → 创建存储桶，保持**私有**（不要开公开访问，页面用一小时有效的签名地址看图）
2. R2 → 管理 API 令牌 → 创建令牌，权限选「对象读和写」，限定到这个桶。把 Access Key ID、Secret Access Key 和账户 ID 填进 `.env.local`
3. 桶 → 设置 → CORS 策略，填入下面的规则。浏览器直传图片需要它，上线后把 Vercel 域名加进 `AllowedOrigins`：

```json
[
  {
    "AllowedOrigins": ["http://localhost:3000"],
    "AllowedMethods": ["PUT", "GET"],
    "AllowedHeaders": ["Content-Type"],
    "MaxAgeSeconds": 3600
  }
]
```

## 部署到 Vercel

### 1. 准备环境变量

Vercel → 项目 → Settings → Environment Variables，把 `.env.local` 里的全部变量填进去（Production 和 Preview 都勾上）：

| 变量 | 说明 |
|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | Supabase 项目地址。带 `NEXT_PUBLIC_` 前缀，构建时就写进前端代码，改完必须重新部署才生效 |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Supabase 的 publishable key，同上 |
| `OWNER_EMAIL` | 唯一能登录的邮箱 |
| `CONNECTOR_ENCRYPTION_KEY` | 加密连接器 API Key 的主密钥。**必须和本地用同一个值**，否则数据库里已加密的 Key 会解不开，需要重新填每家厂商的 Key |
| `R2_ACCOUNT_ID` / `R2_ACCESS_KEY_ID` / `R2_SECRET_ACCESS_KEY` / `R2_BUCKET` | Cloudflare R2 |

`packageManager` 字段在 `package.json` 里，Vercel 会自动用 pnpm 安装，不用改构建命令。

### 2. 选函数地区

部署到离数据库近的地方，否则每次查询要几百毫秒。

1. Supabase → Project Settings → General，看 Region 是哪个（例如 `us-west-1`）
2. Vercel → 项目 → Settings → Functions → Function Region，选同大洲的区域

页面上的出图、规划分镜都在服务端调 API，函数地区只影响它连数据库的速度，连 AI 厂商的快慢取决于厂商本身。

### 3. 首次部署

1. 代码推到 GitHub，Vercel → Add New → Project → 导入仓库
2. Framework Preset 会自动识别成 Next.js，直接 Deploy
3. 部署完成后拿到域名，例如 `https://cab-xxxx.vercel.app`

### 4. 部署后必须做的三件事

**Supabase 登录回跳**

Supabase → Authentication → URL Configuration：

- Site URL 改成 `https://<你的域名>`
- Redirect URLs 加上 `https://<你的域名>/auth/callback`（本地那条 `http://localhost:3000/auth/callback` 可以留着）

不改这一步，点登录邮件里的链接会跳到 localhost，登录不上。

**R2 的 CORS 要加线上域名**

浏览器直传参考照、上传生成结果都走预签名地址，域名不在白名单里会被 CORS 拦下来，页面报「网络错误，可能是 R2 未配置 CORS」。

R2 → 桶 → 设置 → CORS 策略，在 `AllowedOrigins` 里加上线上域名：

```json
[
  {
    "AllowedOrigins": ["http://localhost:3000", "https://cab-xxxx.vercel.app"],
    "AllowedMethods": ["PUT", "GET"],
    "AllowedHeaders": ["Content-Type"],
    "MaxAgeSeconds": 3600
  }
]
```

Preview 环境的域名每次部署都会变，要调试的话把那个域名临时加进去，或者直接只在 Production 上试。

**确认账号和密码**

登录用的是 Supabase 的用户名密码登录：

- 账号不存在或没有密码，登录会一直提示「账号或密码不对」
- 账号是在 Supabase → Authentication → Users 里建的，邮箱必须是 `OWNER_EMAIL`，并勾上 Auto Confirm User
- 忘了密码：Users 里选中这个用户 → 右侧菜单 → Reset password，邮件里的链接会走到 `/auth/callback` 换会话
- 到 Sign In / Providers 关闭 "Allow new users to sign up"。系统本身只认 `OWNER_EMAIL` 一个人，关掉注册是防止别人占坑

### 5. 出图时间长，注意函数上限

出图、规划分镜、批量生成套图都放在 Server Action 的 `after()` 里跑，页面响应完才开始，所以用户不会卡在加载中。相关页面（生成、任务详情、套图、连接器）都声明了 `maxDuration = 300`。

Vercel 各套餐的函数时长上限不同，Hobby 需要开启 Fluid Compute 才能跑到较长时长。如果部署后发现带参考图的生成经常在 100 秒左右中断，通常是平台网关或函数时长到了上限，可以：

- 改用出图更快的模型，或降低图片尺寸
- 一次少量分镜生成，别一口气 9 张
- 把 `src/lib/connectors/drivers/openai-compatible.ts` 里的 `EDIT_TIMEOUT_MS` 和 `runLimited` 的并发数调小

具体上限以 Vercel 控制台的 Functions 设置和官方文档为准。

### 6. 上线后过一遍

1. 用 `OWNER_EMAIL` 和密码登录
2. 「AI 连接器」→ 新建或编辑 → 拉模型列表 → 文本、图片、识图各点一次测试
3. 「模版提示词」上传一张参考图，确认能自动填名称和提示词
4. 「生成图片」跑一张，确认图片存进了 R2（生成记录里能看到缩略图）
5. 「人物」上传参考照，确认浏览器直传没被 CORS 拦
6. 「套图」生成一组，再点「打包下载」

任何一步失败，先看 Vercel → Deployments → Functions 的日志。

### 7. 几个注意事项

- `.env.local` 已在 `.gitignore` 里，别把密钥提交到仓库。密钥一旦提交过，去对应平台重置
- 改了环境变量要重新部署才生效，尤其是 `NEXT_PUBLIC_` 开头的
- 数据库迁移不随部署执行。以后新增 `supabase/migrations/*.sql`，要手动到 Supabase SQL Editor 跑一遍
- Vercel Hobby 免费版仅供个人非商业使用

## 目录

- `src/lib/connectors/` AI 连接器：`meta.ts` 驱动描述，`drivers/` 驱动实现，`repo.ts` 数据读取
- `src/app/(app)/connectors/` 连接器管理页面和 Server Actions
- `src/lib/storage/r2.ts` R2 读写和签名地址
- `src/lib/generation/` 生成任务：`run.ts` API 出图并存 R2，`keys.ts` 对象路径
- `src/app/(app)/generate/` 生成页、任务详情（上传、轮询）、生成记录
- `src/lib/characters/` 人物（脸模）：参考照和固定外貌描述
- `src/app/(app)/characters/` 人物列表、编辑页、参考照直传和「反推外貌」
- `src/lib/series/` 套图：`plan.ts` 分镜规划提示词和拼接，`repo.ts` 看板数据
- `src/app/(app)/series/` 套图新建、看板（单张重新生成）、分镜编辑和 AI 重新规划
- `src/app/(app)/gallery/` 图库瀑布流和详情弹窗
- `src/lib/zip.ts` 打包下载用的最小 ZIP 实现；`src/app/api/series/[id]/zip/` 是下载接口
- `supabase/migrations/` 数据库迁移，0001–0007 按顺序执行
