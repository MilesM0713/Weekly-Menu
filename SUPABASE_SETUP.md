# 从零启用一周菜谱的多端同步

预计需要一个可接收验证邮件的邮箱、Supabase 账号，以及 Weekly-Menu 仓库的配置权限。可以先在本机测试项目中走完整个流程，再给线上网站配置参数。

当前项目已创建，项目标识为 uwpyewtedrjjrweslbxs。本地公开参数和 GitHub Actions 仓库变量已配置。初始化 SQL 已执行，真实账号和照片同步已验收。现有项目无需重复初始化，以下步骤可用于核查或配置新项目。

## 1. 注册账号并创建项目

1. 打开 [Supabase 控制台](https://supabase.com/dashboard)，选择注册。使用邮箱时先完成验证，或使用页面提供的 GitHub 登录。
2. 创建或选择一个组织，选择 Free 套餐。在控制台点击 **New project**。
3. 选择组织，项目名可填 weekly-menu，选择方便各设备访问的区域。生成数据库密码并保存在密码管理器中。数据库密码只用于管理数据库。
4. 点击 **Create new project**，等待项目就绪。使用专用的新项目可以避免已有的宽松 Storage 策略影响照片访问权限。

## 2. 初始化数据库和私有图片桶

1. 在本仓库打开 [supabase/init.sql](supabase/init.sql)，复制完整内容。
2. 在 Supabase 项目左栏打开 **SQL Editor → New query**，粘贴脚本，点击 **Run**。脚本使用单个事务，失败时检查错误并重新运行。相同版本的脚本支持重复执行。
3. 打开 **Table Editor → public → menu_state**，确认有 owner、revision、operation、updated_at、body、tombstones 列。行以账号 UUID 为主键。确认 Row Level Security 已启用。
4. 打开 **Storage → Buckets**，确认存在 **menu-photos**。桶应显示 Private。单文件上限为 512000 字节，允许 image/webp 和 image/jpeg。前端会先解码压缩，再上传二进制。
5. Storage 的 Policies 中应有 menu_photo_read、menu_photo_add、menu_photo_remove。文件名为「账号 UUID / 菜谱 UUID / SHA-256.扩展名」。这个桶使用不可覆盖的文件路径。
6. 确认没有其他允许匿名访问或跨账号访问这个桶的策略。PostgreSQL 的多条 permissive 策略可以同时生效。项目已有其他应用时，请先在测试项目核对策略。

可在 SQL Editor 执行以下只读查询核对安装结果：

```sql
select relrowsecurity from pg_class where oid='public.menu_state'::regclass;
select schemaname, tablename, policyname, roles, cmd
from pg_policies where tablename in ('menu_state','objects');
select id,public,file_size_limit,allowed_mime_types
from storage.buckets where id='menu-photos';
```

管理后台使用高权限身份。账号隔离验收要通过两个普通登录账号完成。[Supabase Storage 访问控制](https://supabase.com/docs/guides/storage/security/access-control)

## 3. 配置邮箱认证

1. 进入 **Authentication → Sign In / Providers**，启用 Email 和密码登录。准备自行注册时打开允许新用户注册的选项。建议保留邮箱验证。
2. 在 **Authentication → URL Configuration** 将 Site URL 设置为实际 Pages 地址，例如 `https://milesm0713.github.io/Weekly-Menu/`。将本地开发地址和正式地址加入允许的 Redirect URLs。本项目开发默认使用 `http://localhost:5173/`。
3. 首次测试可在 **Authentication → Users → Add user** 创建自己的测试账号并完成邮箱确认，也可以在网站设置页注册后打开验证邮件，再回到网站输入邮箱和密码。
4. 这里的应用账号用于访问菜谱。Supabase 控制台账号用于管理项目。各台设备要用同一个应用账号才能看到相同菜谱。

## 4. 获取两个公开参数

从项目 **Connect** 面板或 **Project Settings → API Keys** 找到 Project URL 和 Publishable key。URL 形如 `https://项目标识.supabase.co`，密钥以 `sb_publishable_` 开头。本项目只接受这种公开密钥。

前端构建产物可被访问者下载。Secret key、service_role、数据库连接串和数据库密码必须留在后台。[Supabase API 密钥说明](https://supabase.com/docs/guides/getting-started/api-keys)

## 5. 本地运行与联调

在项目目录使用 PowerShell：

```powershell
Copy-Item .env.example .env.local
npm ci
```

编辑 .env.local 并填入项目实际值：

```dotenv
VITE_SUPABASE_URL=https://你的项目标识.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_你的公开密钥
```

运行 `npm run dev`，打开终端显示的地址。更改环境变量后重启开发服务。两项都留空时可完整使用本地模式。

1. 先在原设备进入系统设置，导出 JSON 备份，确认文件已经下载。
2. 登录后程序打开独立账号空间，检查云端版本。首次使用空账号时会建立初始餐单。已有云端数据会拉取到新设备。
3. 若需上传此前未登录时制作的菜谱，点击 **合并本机访客数据**。同 ID 保留账号已有内容，同名分类复用。遇到重复餐次、同计划项记录或无效关联会整批回滚。原访客库仍然保留。若只需使用云端版本，可跳过合并。
4. 在设备 A 新建菜谱并保存照片。等待顶部「已同步」，在设备 B 用同一账号登录，检查照片、收藏、周计划和制作次数。交换设备再重复一次。
5. 关闭设备 B 网络，编辑菜谱、添加照片。重新联网后检查待同步状态变为已同步，再回到 A 检查。测试冲突时，让两台设备各自离线编辑，依次联网。出现冲突时先导出未同步设备的备份，再选择恢复云端版本。
6. 使用第三个隔离的浏览器配置文件登录另一个账号，确认列表为空。用它的普通会话尝试读取前一账号的照片路径应被拒绝。重复同步时确认 Storage 文件数没有增加。
7. 在应用中更换或移除照片，检查新版本提交后旧照片才被清理。对上传中断留下的无引用文件，设置页支持清理超过一天的对象。
8. 在网络正常时退出账号。系统会先检查并提交修改，成功退出后清理本机该账号数据库，重新显示原访客空间。遇到冲突或上传失败时先处理并备份，再退出。

本地回归命令为 `npm test`、`npm run build`、`npm run test:e2e`。端到端测试需要 Chrome，或按 README 安装 Playwright Chromium。

## 6. 配置 GitHub Pages

1. 将代码提交到目标仓库。在仓库 **Settings → Secrets and variables → Actions → Variables** 创建两个 Repository variables，名称和值与 .env.local 相同。
2. 在 **Settings → Pages → Build and deployment → Source** 中选择 **GitHub Actions**。
3. 推送到 main，或进入 **Actions → Deploy Weekly Menu to Pages → Run workflow**。工作流读取变量、安装依赖、运行测试并部署 dist。环境变量在构建时写入，更新参数后需要重新运行工作流。
4. 访问 Actions 提供的 Pages 地址，打开系统设置，确认出现邮箱登录框。若仍显示本地模式，请检查变量拼写和最新部署版本，并关闭该站所有标签页或主屏幕窗口，再重新打开。
5. 在手机浏览器打开 HTTPS 地址，登录后测试。Android 可通过浏览器菜单安装或添加到主屏幕，iOS Safari 使用分享菜单的「添加到主屏幕」。首次在线打开后可离线启动。每个浏览器或独立窗口的账号缓存行为取决于系统，首次进入新空间时按页面提示登录。

## 7. 常见问题

| 现象 | 检查 |
| --- | --- |
| 登录后看不到原有本地菜谱 | 访客与账号空间独立。在原浏览器、原网址下使用合并功能 |
| 登录失败 | 查看是否已验证邮箱、账号是否属于该项目、邮箱密码是否正确 |
| 能登录但无法同步 | 检查初始化 SQL 是否完整成功、RLS 和桶是否匹配，以及项目是否处于可用状态 |
| 上传失败 | 检查网络、文件类型、桶的 MIME/大小限制和用户目录策略；本地队列保留修改 |
| 两台设备修改后提示冲突 | 先备份当前设备。确认恢复云端版本后，按需从备份中取回修改 |
| 想核对云端空间 | 在存储设置中查询实际文件元数据合计。整个项目配额和用量请在 Supabase 控制台查看 |
| 开发环境无 PWA 缓存 | 使用生产构建并通过 HTTPS 或 localhost 的预览服务访问 |


## 8. 运行真实多端验收

在 Authentication → Users → Add user → Create new user 中建立两个独立、专用的邮箱密码账号并确认邮箱。把这两个普通账号的测试信息仅写入项目内已被 Git 忽略的 .local/sync-test.env。不要使用个人常用账号。文件格式如下：

```dotenv
TEST_EMAIL_A=
TEST_PASSWORD_A=
TEST_EMAIL_B=
TEST_PASSWORD_B=
```

本地配置指向目标项目并执行过初始化 SQL 后，运行 `npm run build` 和 `npm run test:cloud`。测试在电脑、手机、平板三个独立浏览器上下文登录 A，以唯一名称创建两道测试菜谱，验证桌面照片可在手机读取、手机离线新增照片后可在电脑读取、重试不增加版本或图片数。随后用 B 的普通会话检查它无法读取 A 的数据和照片。测试菜谱保留在测试账号内供核对。此项测试独立于部署工作流，账号密码不上传到 GitHub。


## V1.2 食材扩展

已有 V1.1 项目沿用同一套 URL、Auth、RLS、menu_state 和私有 menu-photos 桶。请先完成 [V1.2 备份检查与升级指南](V1.2_UPGRADE_GUIDE.md)，确认后仅执行 [增量迁移](supabase/migrations/1.2.0-pantry.sql)。全新测试项目才按顺序安装 init.sql 和本增量脚本。新增文件路径为用户目录下的 foods 子目录。V1.2 客户端写入使用 menu_commit_v12；迁移前云端写入会报错，待提交数据仍在本地。
