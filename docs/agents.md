# 本机 Agent 接入

1. 启动发布台，在「平台与账号」内登录需要的账号。进入「Agent 接入」，为每个调用方单独命名，勾选账号，按需授权。
2. 把仅显示一次的密钥存入客户端的密钥管理器。每次请求都使用 `Authorization: Bearer <密钥>`。密钥丢失时撤销后重建。服务端仅持久化密钥摘要。
3. 用状态接口确认实际授权的账号 ID 和机器时区。需要提交时，把素材复制到该 Agent 卡片显示的专用目录。只传文件名，按期望顺序排列，不支持子目录、绝对路径和外链。
4. 先用模拟账号或经授权的素材测试。预填会向平台真实上传，可能产生草稿。对外发布前核实素材权利、平台声明、账号身份与公开设置。

## 权限

| 授权 | 用途 |
| --- | --- |
| 默认只读 | 读取授权账号和完全落在范围内的任务。跨未授权账号的整条任务不可见 |
| `fill` | 真实上传并填写，停在提交前 |
| `timer` | 创建未来自动提交的单次、周期预约 |
| `now` | 上传并尝试立即提交 |
| `manage` | 批量暂停、恢复、改期或取消授权账号的待执行预约，包括人或其他 Agent 创建的任务。可将预约提前到近期执行 |

撤销密钥后，接口不再接受该密钥。既有预约继续执行，需另行暂停或取消。专用目录的原件由用户自行管理。请勿转发端口到公网。该程序面向本机单用户，权限仅约束经 Agent 接口发起的调用。拥有本机系统、任意命令或浏览器控制权限的软件仍可能直接操作桌面和数据目录。

## MCP

在支持 Streamable HTTP、自定义鉴权头的本机客户端中，添加服务地址 `http://127.0.0.1:17843/mcp`，将密钥作为 Bearer 凭证。修改过端口时使用界面显示的地址。仅云端运行的客户端无法直接访问此地址。

使用无会话的 JSON 响应，实现 [MCP 2025-06-18 HTTP 传输](https://modelcontextprotocol.io/specification/2025-06-18/basic/transports) 中的 POST 请求方式，支持[初始化](https://modelcontextprotocol.io/specification/2025-06-18/basic/lifecycle)、ping 和[工具调用](https://modelcontextprotocol.io/specification/2025-06-18/server/tools)。没有常驻 SSE 流。先执行 `tools/list` 查看当前授权可用的工具。

| 工具 | 参数及返回值 |
| --- | --- |
| `desk_status` | 空对象。返回 accounts、jobs、scope 和 timezone |
| `desk_files` | 空对象。列出专用目录中的素材文件名，需要任一上传权限 |
| `desk_publish` | 参数同下方 posts JSON，返回首条预约 id、总数 count 和周期组 series |
| `desk_batch` | 参数同下方 batch JSON，返回 updated 数量 |

给 Agent 的示例指令可写为“调用 desk_status 查询下周的排期，按日期列出标题、账号和状态。只读，不要修改任务。”

## REST

先通过安全方式将密钥注入进程环境变量 `OPD_KEY`。在 PowerShell 查询状态的示例为

```powershell
$base = 'http://127.0.0.1:17843/api/v1'
$headers = @{Authorization = 'Bearer ' + $env:OPD_KEY}
$state = Invoke-RestMethod -Uri "$base/state" -Headers $headers
$state.accounts | Format-Table id,name,type,enabled
$state.jobs | Select-Object id,title,mode,when,series
```

### POST /api/v1/posts

请求类型为 `application/json`。以下示例会上传到真正的创作后台并预填，需先替换账号 ID 与素材文件名。

```json
{
  "ids": ["ACCOUNT_ID"],
  "format": "photos",
  "mode": "fill",
  "files": ["01.jpg", "02.png"],
  "title": "城市散步指南",
  "desc": "周末沿河步行路线。",
  "tags": ["城市", "散步"],
  "requestKey": "walk-001-preview",
  "confirm": true
}
```

- 每个新请求使用唯一的 requestKey，长度不超过 100。已有记录时同一密钥重用标识会被拒绝。超时先查状态，避免换标识重复提交。所有写操作必须显式传 confirm 为 true。
- mode 可选 fill、timer、now。timer 需传 when，可用带时区的 ISO 时间字符串或 Unix 毫秒。可选 repeat 如 `{"kind":"weekly","days":[1,3,5],"count":6}`，0 代表周日。其余规则为 daily、workdays 和 interval。interval 要求 step 为 1–90 天。count 含首次，范围 2–60。所有时间须在未来一年内，以服务端时区展开。
- 视频用 `"format":"video"`，files 仅一个视频，可另传 cover 文件名。视频号需 short 短标题，B 站视频至少一个标签，微博视频需封面和 kind、statement、category，按需另填 subcategory。小红书的 ai 为布尔值。字段取值与界面一致。
- 对接已有文件上传系统时，也可向同一路径 POST 二进制流。把 JSON 元数据按 UTF-8 编码再转为 Base64 放在 X-Meta 请求头，传准确的 Content-Length。图文用 sizes 依次声明各图字节数，按顺序直接拼接图片。视频提供 filename 和 coverSize，先视频后封面。此方式直接上传请求体，省略 files 和 cover。

### POST /api/v1/batch

```json
{"ids":["JOB_ID_1","JOB_ID_2"],"op":"pause","confirm":true}
```

ids 为 1–200 个预约 ID。op 可选 pause、resume、move、cancel。move 需提供 when（最早任务的新时间，Unix 毫秒），可选 spacing（每两条相隔的分钟数，1–10080）。省略 spacing 保持原间隔。任务状态冲突时整批不执行。取消后无法恢复。

请求成功只表示已登记或已修改本地任务。使用 GET /api/v1/state 检查每个任务的 parts。accepted 表示检测到成功提示，manual、unknown 或 missed 需人工核对。请在平台后台确认是否通过审核并公开。
