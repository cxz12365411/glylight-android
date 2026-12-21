# 荧标 GlyLight 3.0.0

荧光照片读色、标准曲线和定量研究工具。离线安卓应用与单文件电脑版共享读图和拟合代码。3.0 新功能在「通用荧光」内。草甘膦专项和论文演示保留原有流程。论文作者没有为本工具提供认证。未经独立方法学验证，请勿将计算结果当成已经验证的浓度报告。

## 打开与升级

- Android 8.0 及以上，建议更新 Android System WebView。包名 `cn.glylight.lab`，versionCode 3，目标 API 35。先将涉及的项目分别导出 ZIP，再使用同签名 APK 覆盖安装。如手机提示签名冲突，先保留旧版及数据，核对签名。请勿为了重装而先卸载。
- 原有通用项目使用原数据库。打开旧读数时，程序会按原三圈数据补算颜色，保留已存读数与历史反算。旧版本的曲线不追补整图留出评分。旧照片没有相机回报，导出时相应字段为空。
- 安卓申请可选相机权限，未声明联网权限。可拒绝相机权限而继续使用相册。电脑版用新版 Chrome 或 Edge 直接打开 HTML。两端各自存储，文件移动或清理浏览器数据后本地记录可能不可用。电脑浏览器不能操作 Android 相机锁。
- 读入 JPEG、PNG 或静态 WebP。上限为长边 8192 像素、2400 万像素、32 MiB。原图以输入文件为准。请优先使用相机原文件，避免截图和社交平台再次编码。

## 七步走通

1. 「试一次五管练习 → 生成标准图」进入独立模拟项目。也可用「相册导入」在快速读图里看自己的图。正式测定请先「新建项目」记录采集条件和单位。
2. 安卓「实验相机」用于同一拍摄会话内的曝光和白平衡锁定。固定机位及照明，待画面稳定后依次开启两个锁，观察设备回报。每批最多 8 张，点完成后逐张分析并保存。只点快门不会将读数计入导出。若切换应用、重启相机或切换锁，重新核对会话和锁定情况。
3. 每图可有 1 至 12 管。对照样品编号检查管序、直径和每管的三个圈。自动找管适合深色背景和单排竖管。可点图、拖动和逐像素微调。运行「检查选区偏移 ±2 像素」，重新取样后需重做检查。
4. 「取色与校正」可读取原图单像素或圆区，复制 HEX。各管下方同时显示 HSV、Lab、色差。默认参考本图首管。需要用 ΔE₀₀ 建曲线时先固定同一个参照色，尽量使用独立的参考样。固定管色保留当前处理后小数精度，移动试管不会更新已固定值。
5. 在模拟图上选择「标准色卡 → 放置练习色块」，展开校正矩阵，黄色块单独核验。再用「扣背景」在均匀的匹配背景上设点。真实实验没有经过验证的参考时保留原图。多张图需重新取参照，同尺寸可以套用上次标液图的位置，逐张检查无误再保存。
6. 标准液使用已知浓度。至少三个不同正浓度档才拟合。空白单列。核对 12 项信号的线性及对数模型，检查方向、残差、可评估组、失败与跳过数。保存并启用方法后，用另外制备的质控样核验，最后再测未知样。用「复制条件」开始新批次，不沿用旧曲线。
7. 「记录 → 导出 → Excel 和原图 ZIP」。逐一处理所有待处理照片后再归档。ZIP 含 12 表工作簿、project.json 和输入图片。它用于外部复查，当前版本没有从 ZIP 恢复数据库的功能。原图可能带 EXIF 元数据，请先核对分享范围。

详见 [3.0 数据与计算说明](CONTRACT.md)。旧流程可查 [2.0 使用记录](README-2.0.md)、[2.0 计算说明](CONTRACT-2.0.md) 和 [草甘膦专项手册](docs/中文操作手册.html)。历史版本的构建说明与工作表数量仅对应当时版本。

## 构建 Android 版

本地脚本使用 JDK 17、Android SDK Platform 35、Build Tools 35.0.0、bash、zip 和 openssl，安装好工具后可离线构建。macOS 示例

```bash
export JAVA_HOME="$(/usr/libexec/java_home -v 17)"
export ANDROID_HOME="$HOME/Library/Android/sdk"
bash scripts/build-apk.sh
"$ANDROID_HOME/build-tools/35.0.0/apksigner" verify --verbose --print-certs build/glylight/GlyLight-3.0.0.apk
```

构建密钥目录由 `GL_SIGNING_DIR` 设置，默认使用用户目录的 `.android/glylight-signing`。目录中没有签名时脚本新建一套本地密钥。源码没有私钥与密码。异机生成的签名无法覆盖原签名安装包。另附可在 Android Studio 打开的 Gradle 工程文件，AGP 8.7.3，不含 Gradle wrapper。

## 生成独立网页

```bash
python3 scripts/portable.py build/GlyLight.html
python3 scripts/portable.py build/study.html --example "../五管-原图与分析.zip"
```

第二条命令可选。将一份单图归档的原图、几何、单位和标称值嵌入网页，浏览器打开「复算来图 · 逐管看公式」时现场计算。不会自动导入历史结果或校正参数。演练照片不写入实验项目。安卓 APK 和源码均未内置用户的五管照片，不要把带照片的电脑示例版当作公共版传播。

## 自动检查与复核

使用较新的 Node.js、Python 3.10+、本机 Chrome 或 Chromium。可用环境变量 `CHROME_PATH` 与 `GL_CHROME` 指向浏览器可执行文件。Little CMS 核对需要共享库 lcms2，可使用带此库的 Pillow wheel。命令从源码根目录运行。

```bash
python3 -m venv .venv
source .venv/bin/activate
python -m pip install -r tests/requirements.txt
node --test tests/*.test.js
python tests/roi_browser.py
python tests/report_verify.py
python tests/flow.py build/classic
python tests/verify_practice.py build/classic/single.zip
python tests/studio_flow.py --out build/studio
python scripts/portable.py build/GlyLight.html
python tests/studio_flow.py --app build/GlyLight.html --out build/web
python tests/color_flow.py --app build/GlyLight.html --out build/checks
python tests/recheck_color.py build/checks/color.zip
```

可选的 CIEDE2000 全套外部基准使用 [Sharma、Wu 和 Dalal 数据页](https://hajim.rochester.edu/ece/sites/gsharma/ciede2000/) 上的 34 行七列纯文本测试数据。文件另行取得。设定后多执行一项测试。

```bash
CIEDE2000_FILE=/path/to/ciede2000testdata.txt node --test tests/*.test.js
```

以下脚本专用于随附五管例图和本例 G/B 线性曲线。将原图归档和逐像素工作簿放在源码根目录的上一级。检查项含原始 JPG 哈希、2055 个像素、45 组位置、两种色差、原图与表格、内部留出以及两管独立位移的 81 种组合。

```bash
python tests/recheck_tubes.py "../五管-原图与分析.zip" --formula "../五管荧光-逐像素公式复算.xlsx"
python tests/recheck_color.py "../五管-原图与分析.zip"
python tests/verify_positions.py "../五管-原图与分析.zip"
```

若另有同图、同选区、相同完整精度参照的手机导出，最后一条可加 `--peer 手机归档.zip`。另可用 `python tests/five_photo.py build/GlyLight.html 原始五管照片.jpg build/five` 重放浏览器取样。该脚本使用本例观察到的自动定位起点与人工微调，其他照片或解码器可能需要不同坐标。

## 文件定位

- `app/src/main/java/cn/glylight/lab/` 包含安卓入口、实验相机和本地图片访问。
- `app/src/main/assets/` 下，`roi.js` 处理方向、掩模和解码，`rack.js` 管理多管，`chromatics.js` 执行色彩变换，`colorTools.js` 管理取色界面，`analysis.js` 实现拟合与交叉验证，`studio.js` 管理界面和事务，`archive.js` 定义导出。
- `tests/` 包含合成样品、浏览器交互、数值单测和独立复算工具。
