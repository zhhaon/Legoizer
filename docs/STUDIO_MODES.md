# Studio: local editor and server modes / 本地编辑与服务器模式

One frontend supports two explicit build modes. Server mode is the default;
backend failure does not silently switch modes or replace the component catalog.
同一前端支持两种明确的构建模式。默认使用服务器模式，后端断连不会自动切换目录或模式。

## Server / 服务器模式

Use the existing backend and `npm run build`. `VITE_STUDIO_API_URL` optionally
sets the API base (including `/api`); otherwise `/api` is used. Remote backends
need HTTPS, authentication appropriate for deployment, and the exact frontend
origin in `STUDIO_CORS_ORIGINS`. There is no runtime remote-backend connection UI.
继续使用现有后端和 `npm run build`。可通过 `VITE_STUDIO_API_URL` 设置 API 根地址
（包含 `/api`），默认同源 `/api`。跨站部署需配置 HTTPS、部署认证和 CORS。
本版不提供网页运行时连接远程后端的界面。

## Local editor / 纯前端模式

From the project root, using the project's Python environment:
在项目根目录中使用项目 Python 环境生成公共静态目录：

```bash
.venv/bin/python -m studio.scripts.export_catalog
cd studio/frontend
npm ci
STUDIO_BASE_PATH=/Legoizer/ npm run build:pages
```

Publish `studio/frontend/dist-pages` to GitHub Pages. For a root/custom domain use `/`
as the base path. The manual **Studio GitHub Pages** workflow builds and deploys
the committed catalog; it does not start on push. Configure Pages to use GitHub
Actions, then dispatch the workflow when ready. No publication is needed for local use.
发布 `dist-pages`；根域名部署使用 `/`。仓库提供手动触发的 GitHub Actions 工作流，使用已提交
的静态目录，不会因 push 自动发布。需将 Pages 来源设为 GitHub Actions。

Regenerate and commit `public/catalog.json` after changing Python components,
configuration schemas, templates or model defaults. It contains only public
metadata/configuration, never local environment paths, tokens or training records.
The recorded source revision identifies the catalog baseline. Local mode never
requests `/api`: it uses static catalog/templates, browser validation/compiler,
local project storage and file import/export. Training/evaluation/resource controls
explain that execution happens on the user's server. Benchmark uses a bundled static snapshot in local mode.
修改 Python 组件、配置格式、模板或默认值后，请重新生成并提交静态目录。目录只包含公共配置，
不含令牌、训练历史或本机环境信息。纯前端模式不请求 `/api`，支持本地保存、导入、校验与导出。
训练、评估和资源准备需后端；Benchmark 在纯前端模式使用打包的静态快照。浏览器校验不会声称完成 Python 实例化检查。

## Portable packages / 可迁移配置包

Open **YAML Preview**. Set a relative directory, generate
the package, then copy any file/commands or download individual files/a ZIP.
The same interface is available in server mode, where configs are resolved by Python.
打开 YAML Preview，设置相对目录后生成配置包，可复制或下载单个文件，也可下载 ZIP。
服务器模式使用相同入口，由 Python 解析配置。

For manual execution, extract the ZIP into an installed Legoizer checkout. The ZIP includes
`config/exported/<name>/{model,exp,data,embed}.yaml`, `prepare.json`, `graph.json`
and bilingual README content selected by the UI language. Copy users must save
these files under the displayed directory. Run the displayed resource preparation
command before training. Preparation can download resources and replaces the
package's data/embed YAML with prepared configs. External HF preparation also
writes `prepared-model.yaml`, which its training command uses. No automatic
training or download occurs when exporting. Install the project dependencies and
provide the raw datasets/authorized HF_TOKEN as needed. All paths are relative to
the project root. Set device and seed in Training before export. Auto device exports
GPU 0; select CPU explicitly for CPU servers. The command retains the seed. In the server-run guide (available in both modes), select CUDA and enter a
non-negative GPU index for the target server; the command uses that index.
The original local training panel only selects the device type. Server mode keeps
the detected GPU dropdown. With CUDA_VISIBLE_DEVICES, enter a visible device index.
手动运行时将 ZIP 解压到已安装的项目根目录。复制方式需按展示目录保存所有文件。先执行资源准备命令，
再训练；准备步骤可能下载资源并更新包内 data/embed 配置。External HF 会生成 prepared-model.yaml。
导出操作本身不会下载或训练。目标服务器需要安装依赖、准备原始数据，并在必要时设置 HF_TOKEN。
设备和种子沿用 Training 设置；自动设备导出为 GPU 0，CPU 服务器请明确选择 CPU。
两种模式的运行引导均可填写目标服务器的非负显卡编号；原训练设置不提供手动编号输入，
服务器模式仍保留实际检测到的显卡列表。
设置 CUDA_VISIBLE_DEVICES 时，请填写可见设备编号。

Local YAML import accepts resolved model YAML; unresolved imports/variables are
rejected. Graph JSON preserves all training/dataset settings and is preferred for
moving projects between modes. Browser-known columns come from the static config;
additional columns present only in server UniTok tables require server mode or a
refreshed catalog. Static checks cannot verify files, GPU memory or Python construction.
本地 YAML 导入只接受已展开的模型配置。跨模式迁移推荐 Graph JSON，可保留完整训练和数据设置。
静态目录无法发现服务器 UniTok 表中的额外字段，也不能验证本机文件、GPU 显存或 Python 构造。

## Separate build outputs / 分离构建产物

`npm run build` explicitly selects server mode, uses root asset URLs and writes
`dist/`, which the Python backend serves. `npm run build:pages` explicitly selects
local mode and writes `dist-pages/`. Pages builds never clean or overwrite `dist/`.
Use `STUDIO_BASE_PATH=/Legoizer/ npm run preview:pages` to preview a Pages build
with the same base path used when building. Mode selection overrides a leftover
`VITE_STUDIO_MODE` environment variable for these two build scripts.

`npm run build` 明确使用前后端模式、根路径资源地址，输出到后端托管的 `dist/`。
`npm run build:pages` 明确使用纯前端模式，输出到 `dist-pages/`，不会清空或覆盖服务器产物。
预览 Pages 时请使用与构建一致的子路径，例如
`STUDIO_BASE_PATH=/Legoizer/ npm run preview:pages`。两个构建脚本均显式指定模式，
不受遗留的 `VITE_STUDIO_MODE` 环境变量影响。

## Static Benchmark / 静态 Benchmark

Local mode reads `public/benchmark.json` from the Pages base path, including all
configuration details. Filtering, sorting, charts and JSON downloads work without
backend calls. The display label is November 16 data; `snapshot_date` is the
requested display date; the static file does not retain capture timestamps.
This is not a reconstructed historical API response.
Server mode continues to use the live API. Refresh explicitly from the root:

```bash
.venv/bin/python -m studio.scripts.export_benchmark --display-date 2026-11-16
```

纯前端从 Pages 子路径加载静态列表及全部配置详情，保留筛选、排序、图表和下载。
界面按要求标注“11月16日数据”；文件不保留实际抓取时间。
服务器模式继续使用实时 API。更新静态快照后需重新构建 Pages。

## One-command server execution / 一键安装与训练

In YAML Preview choose **Export and run on your server**. Local-mode Train opens
the same dialog; server-mode Train still submits online runs. Set absolute project
and uploaded ZIP paths, device/GPU index and installation profile. Defaults are
`~/legoizer` and `~/legoizer-export.zip`. Device defaults to the outer training
properties (including its CUDA index) and remains editable in the dialog. `~/` is expanded by the
server shell to its home directory; device selection in this dialog applies to
the exported job without changing the online training device. Download the ZIP and upload it to the configured server path. The generated
installation command downloads the launcher from GitHub, saves it beside the ZIP
as `legoizer-launch.sh`, then executes it only when the download succeeds. No
separate script download, extraction or Python installation is needed. Copy the
generated commands:

```bash
curl --fail --location --retry 2 --output /tmp/legoizer-launch.sh https://raw.githubusercontent.com/zhhaon/Legoizer/main/studio/scripts/launch.sh && \
bash /tmp/legoizer-launch.sh install --project /srv/Legoizer --profile training --torch cpu
bash /tmp/legoizer-launch.sh train --project /srv/Legoizer --bundle /tmp/legoizer-export.zip
```

Installation follows the latest public **main** branch, with no source revision
lock. The script is fetched from main and first installation clones main. Rerun
the same installation command to fetch and fast-forward the existing checkout.
The installer never resets local edits, switches branches or force-merges history:
commit/stash local work and resolve divergence yourself before retrying. Finish or
cancel active jobs before updates. Git checkouts are required for repeatable source
updates; archive installations must migrate to a new Git checkout. Dependency
fingerprints still allow matching environments to be reused. Full Studio rebuilds
when the source revision changes; restart an already running service afterwards.

`run` combines installation/update and training when passed `--bundle`. Auto detects
CPU/CUDA; CUDA must pass a real PyTorch check. Explicit CUDA never falls back to CPU.
GPU indices refer to devices visible through CUDA_VISIBLE_DEVICES.

默认项目路径为 `~/legoizer`，ZIP 路径为 `~/legoizer-export.zip`，设备默认沿用外部训练属性（含 CUDA 编号），可在弹窗内修改。`~/` 会在服务器
展开为主目录；弹窗内设备选择仅用于导出任务。仅上传 ZIP 并执行安装、训练命令。启动脚本和项目代码均跟随 GitHub main 最新分支，不锁定
提交版本；重复安装即可更新。已有源码只做快进更新，本地改动、分支冲突或运行中的任务会
阻止更新，不会重置或覆盖。匹配环境可复用，完整 Studio 更新源码后会重新构建前端；
已启动服务需重启。旧的压缩包安装目录需迁移到 Git 克隆目录，随后即可持续更新。

### Profiles and prerequisites / 安装内容与前提

* **Use existing installation (train only)**: skip the installation step, source
  updates and launcher download. Upload a fresh ZIP and use the existing project's
  `.venv/bin/python` task runner directly. Status/log/cancel/result commands use the
  same existing runner. No launcher file is required. Resource preparation still
  happens as needed during training.

“使用已有安装（仅训练）”适合重复训练：上传新 ZIP 后直接使用项目现有 Python 环境，
跳过安装、源码更新和启动脚本下载。页面与包内指南仅提供训练步骤，状态等管理命令也
直接调用现有任务运行器；缺失的训练资源仍按需准备。

* **training** (default): Python and the common training/resource executor; no
  Node.js, frontend build or web service. Shared Python API/schema packages remain
  dependencies of the common executor.
* **studio**: training plus Node/npm and a frontend build. Start the installed app
  with `bash studio/run.sh`; installation does not start it.

Linux/WSL2, Bash, curl, tar and Git are required. The launcher uses Python 3.11 if
available, otherwise installs uv and managed Python inside the project's `.tools/`,
without sudo or shell profile changes. The uv installer comes from its official
HTTPS endpoint. Full Studio downloads Node.js 22 when absent and verifies its
published SHA-256, then builds from current main. Prebuilt frontend releases are
not yet published. Existing Node must be 20+. GPU drivers and basic system tools
must already be installed. Allow access to GitHub, Python/PyTorch package sources
and resource publishers. Environment fingerprints cover dependency inputs and
CPU/CUDA flavor; reuse still requires pip consistency and runtime checks.

默认仅安装训练环境，无需 Node.js，不构建网页、不监听端口。缺少 Python 时在项目目录
自动准备；完整 Studio 额外准备并构建前端，安装后自行启动。不安装系统软件或驱动，
无需 sudo，不修改 shell 配置。联网、数据访问权限和显存仍是训练前提。

For an existing checkout, the lower-level installer also supports:

```bash
bash studio/setup.sh --profile training --python /path/to/python3.11 --torch cpu
```

Its historical default remains `--profile studio`.

### Packages, jobs and results / 配置包、任务与结果

Manifest format 1 records source revision, SHA-256 for six configuration files and
dependency inputs, plus device/seed metadata. Imports reject unsafe ZIP paths,
duplicates, oversized contents, and checksum failures.
Source and dependency metadata is informational and never blocks a newer runtime.
Graph/schema/config validation still applies; a future incompatible schema may
require re-exporting a package. Checksums detect corruption, not publisher authenticity. Old ZIPs must be exported
again for the launcher; existing manual trainer commands remain usable.

Each training command returns a new run ID, preserving the source ZIP under
`studio/backend/workspace/runs/<id>/source.zip`. Inputs are copied to a unique
generated directory before preparation modifies them. The CLI uses the same
executor, provisioner and real trainer as online Studio, with logs, metrics,
cancellation and run history. It runs detached from SSH. Repeating a command starts
a new experiment, **not checkpoint resume**. File device locks coordinate online
and CLI training; preparation can run concurrently with resource cache locks.

```bash
bash /tmp/legoizer-launch.sh status --project /srv/Legoizer RUN_ID
bash /tmp/legoizer-launch.sh logs --project /srv/Legoizer RUN_ID --follow
bash /tmp/legoizer-launch.sh cancel --project /srv/Legoizer RUN_ID
bash /tmp/legoizer-launch.sh result --project /srv/Legoizer RUN_ID --output /tmp/result.zip
```

Replace RUN_ID with the submitted ID. Finished tasks export a ZIP with the real run
record, effective configurations, log and available metric CSV. Model weights stay
at trainer checkpoint paths. Self-hosted Studio lists CLI runs from the same
checkout, including workers surviving backend restarts. Browser result import and
runtime remote-backend connections are future extensions. If a token is entered in
Training, the server-run ZIP includes a checksum-verified `credentials.json` and the
dialog warns that the ZIP contains a secret. The updated CLI uses it automatically,
otherwise falling back to the server's HF_TOKEN. It passes the token through the
worker environment, with log redaction, and excludes credentials from the retained
run package and result exports. Keep the original ZIP private. Target checkouts
must have this credential-aware package loader/CLI; older runtimes need updating.

每次执行创建独立任务并保留移除凭据后的配置 ZIP，资源准备只改任务副本。后台训练不受 SSH 断连影响。
可查状态、跟踪日志、取消和导出结果；重复执行新建实验，不是断点续训。网页和 CLI 共用
文件设备锁。自部署 Studio 可查看同一项目的 CLI 任务。结果包不包含模型权重。
纯前端导入结果与网页连接其他后端暂未实现。训练属性中填写的令牌会作为 credentials.json 随服务器运行 ZIP 导出，窗口会明确提示。更新后的服务器 CLI 自动读取并通过进程环境传递；未填写时回退到服务器 HF_TOKEN。命令和配置预览不含令牌，日志会脱敏，保留的任务配置副本和结果包不含凭据。原始 ZIP 仍含令牌，请勿公开分享。目标服务器需更新到支持凭据文件的版本，令牌本身必须有权访问该模型。

### Release preparation / 发布前准备

Publish the implementation to the public **main** branch. Installation commands
always fetch its latest launcher and source. Refresh the static catalog and rebuild
both frontend modes after component/schema/default changes, then publish the desired
artifacts. An older export may run on a newer source version without matching Git
SHAs or dependency fingerprints; its actual configs still need to be valid.

将实现发布到公开 main 分支即可，安装命令会持续获取最新启动脚本和源码。组件、配置格式
或默认值变化后，应刷新静态目录、重建并发布前端。训练包记录的 Git/依赖信息仅供诊断，
不要求与当前源码一致；配置自身仍需通过实际校验。

### CUDA automatic selection in the server-run guide / 服务器运行的 CUDA 自动选卡

The guide offers **CUDA(Auto)** / **CUDA（自动）** separately from manual GPU
selection. It exports `device: cuda, cuda_index: null`, so both fresh installations
and existing-installation training use the same executor as online Studio. On task
submission, the server chooses the visible GPU with the largest free memory using
`torch.cuda.mem_get_info`. It does not choose a GPU in the browser and does not
silently fall back to CPU. Manual selection still preserves an explicit GPU index.
The general Auto option retains its existing CPU/CUDA detection behavior.

选择“CUDA（自动）”会导出 `device: cuda, cuda_index: null`，两种训练入口均复用外部训练
的选卡逻辑，在服务器提交任务时选择剩余显存最多的可见显卡。不会在浏览器选卡，也不会
在 CUDA 不可用时静默切换 CPU。“CUDA（指定显卡）”仍可手动填编号，普通“自动”保持原逻辑。
