# 荧标 GlyLight 2.0.0

中文离线安卓图像分析工具。2.0 新增「通用荧光」工作区，适合一张照片内的 1 至 12 管荧光样品，也可逐张读图。项目、批次、照片、浓度、曲线版本和质控记录相互关联。与特定论文的原作软件无隶属关系，不能据软件测试推断实际检测性能。

包名 `cn.glylight.lab`，版本号 2，最低 API 26，目标 API 35。采用系统 WebView、本机 IndexedDB 和文件选择器，无账号和联网权限。请保持 WebView 更新。既有 1.0 用户建议先导出记录和原图再原位升级。升级后可能仍在上次的草甘膦界面，点顶部「通用荧光」。原来的「草甘膦」及「论文演示」保留单独工作流。

## 使用顺序

1. 首页点「试一次五管练习」，生成标准图，核对后保存，选 G 线性并确认启用，再选「模拟质控」。这是单独的合成数据项目。完成后点「回到实测项目」。
2. 查看普通照片时点「相册导入」，支持 JPEG、PNG 和静态 WebP。长边至多 8192 px，最多 2400 万像素且文件不超过 32 MiB。颜色统计使用方向校正后的原始解码像素。请检查白圈，自动找管针对深色背景、单排竖管，不适合所有构图。允许手动设置管数、位置和直径。轻点切换管号，拖动或用方向键微调。
3. 提取 R、G、B、G/B、B/G、相对亮度 Y。点「这个数是怎么算的？」核对公式。点「检查选区偏移 ±2 像素」记录 3 × 3 网格的敏感性。调整取样区会使旧偏移检查失效，保存前需重做。各圈属于同管不同位置。
4. 正式实验为每种分析物、传感器、基质和采集条件独立建项目。程序通过系统相机拍摄，未接管曝光和白平衡。优先用锁定条件的专业模式拍摄，再导入未重编码原图。新批次选择「复制条件」，不沿用旧曲线。
5. 标准液按实际标称浓度填写，0 作为空白。至少三个不同正浓度档才拟合。可选择连续范围。查看信号方向、残差与内部留出。多指标筛选仅用于探索，需使用独立制备且未用于拟合的样品复核方法准确度。没有给定量结果的记录请查状态列。
6. 「记录 → 导出 → Excel 和原图 ZIP」保存完整项目。原图保留输入字节，工作簿含八个工作表，另有可供编程读取的 project.json。应用不提供把 ZIP 回灌到数据库的功能。卸载、清理存储或清理浏览器数据可能使本机记录丢失。不要把照片的三次读数当作三份独立实验。

数值定义见 [CONTRACT.md](CONTRACT.md)。旧工作区的说明保存在 [README-1.0.md](README-1.0.md) 和 [旧版操作手册](docs/中文操作手册.html)，其中历史版本号和输出路径仅用于对照。对当前源码请按下文构建。

## 构建

构建脚本要求 JDK 17、Android SDK Platform 35、Build Tools 35.0.0、bash、zip 及 openssl，工具已安装时不依赖 Gradle 下载。可在 macOS 项目根目录执行以下命令。

```bash
export JAVA_HOME="$(/usr/libexec/java_home -v 17)"
export ANDROID_HOME="$HOME/Library/Android/sdk"
bash scripts/build-apk.sh
"$ANDROID_HOME/build-tools/35.0.0/apksigner" verify --verbose --print-certs build/glylight/GlyLight-2.0.0.apk
```

脚本优先使用 `GL_SIGNING_DIR` 指定的私有目录，默认在本机用户家目录下的 `.android/glylight-signing`。不存在时生成本地签名。源码不含签名密钥、签名口令及原始研究图片。在其他机器上新生成的签名不能覆盖已安装的异签名版本。请勿为安装异签名构建而直接卸载带有记录的版本。另附 Android Gradle Plugin 8.7.3 工程文件，可在已有兼容 Gradle 环境的 Android Studio 中打开。未附 Gradle wrapper。

## 独立网页与示例

```bash
python3 scripts/portable.py build/GlyLight.html
python3 scripts/portable.py build/with-study.html --example "../五管-原图与分析.zip"
```

第二条可选命令读取单张照片的示例导出包。输出 HTML 包含照片字节、原坐标和已知标签，读数由浏览器重新计算。点击「复算来图 · 逐管看公式」查看，不向正式项目写入示例记录。请勿将带私人原图的版本公开分发。Chrome 或 Edge 打开本地文件即可，浏览器存储和安卓存储分别独立。

## 测试与独立核算

需要近期 Node.js、Python 3.10+ 和 Chrome 或 Chromium。可用 `CHROME_PATH` 指向浏览器可执行文件。以下命令不读取手机相册。浏览器测试使用临时配置和合成图片。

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
python tests/studio_flow.py --app build/GlyLight.html
```

本次五管归档与逐像素工作簿另附在完整交付包。把二者与源码文件夹放在同一级，进入源码文件夹，运行以下命令。此脚本单独解码这张指定示例的 JPG，按圆形掩模重算 RGB、Y、45 组位置读数、回归和留出误差，对比项目 JSON、APP 导出的 Excel 与独立逐像素工作簿。仅适用于这套示例的几何、列顺序和 G/B 线性模型。勿以 Python 的 -O 优化选项关闭核验断言。

```bash
python tests/recheck_tubes.py "../五管-原图与分析.zip" --formula "../五管荧光-逐像素公式复算.xlsx"
```

旧流程的 single.zip 只含单个曲线版本，可由 verify_practice.py 复核。旧流程中的 test.zip 有两个曲线版本，用于回归测试历史引用。通用模式的实践数据由 studio_flow.py 检查。

