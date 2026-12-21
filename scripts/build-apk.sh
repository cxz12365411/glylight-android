#!/usr/bin/env bash
# Offline after installing JDK 17, platforms;android-35 and build-tools;35.0.0.
set -euo pipefail
umask 077
cd "$(dirname "$0")/.."
ROOT="$PWD"
SDK="${ANDROID_HOME:-${ANDROID_SDK_ROOT:-$HOME/Library/Android/sdk}}"
export PATH="${JAVA_HOME:?Set JAVA_HOME to JDK 17}/bin:$PATH"
BT="$SDK/build-tools/35.0.0"
ANDROID="$SDK/platforms/android-35/android.jar"
D="$ROOT/build/glylight"
M="$ROOT/app/src/main"
[ -f "$ANDROID" ] && [ -x "$BT/aapt2" ] || { echo "Missing Android SDK 35 / Build Tools 35.0.0" >&2; exit 1; }
mkdir -p "$D"
T="$(mktemp -d "$D/build.XXXXXXXX")"
trap 'rm -rf "$T"' EXIT
mkdir "$T/classes" "$T/dex"
sed 's/<manifest /<manifest package="cn.glylight.lab" android:versionName="3.0.0" android:versionCode="3" /' "$M/AndroidManifest.xml" > "$T/AndroidManifest.xml"
"$BT/aapt2" compile --dir "$M/res" -o "$T/resources.zip"
"$BT/aapt2" link -o "$T/base.apk" -I "$ANDROID" --manifest "$T/AndroidManifest.xml" --min-sdk-version 26 --target-sdk-version 35 -A "$M/assets" "$T/resources.zip"
javac -encoding UTF-8 --release 8 -classpath "$ANDROID" -d "$T/classes" "$M"/java/cn/glylight/lab/*.java
jar cf "$T/app.jar" -C "$T/classes" .
"$BT/d8" --release --min-api 26 --lib "$ANDROID" --output "$T/dex" "$T/app.jar"
(cd "$T/dex"; zip -q -0 "$T/base.apk" classes*.dex)
"$BT/zipalign" -f 4 "$T/base.apk" "$T/aligned.apk"
K="${GL_SIGNING_DIR:-$HOME/.android/glylight-signing}"
mkdir -p "$K"
if [ ! -e "$K/key.jks" ]; then
    [ -e "$K/password" ] || openssl rand -hex 30 > "$K/password"
    keytool -genkeypair -storetype PKCS12 -keystore "$K/key.jks" -storepass:file "$K/password" -alias glylight -keyalg RSA -keysize 3072 -validity 10000 -dname "CN=GlyLight Local, O=Research"
fi
"$BT/apksigner" sign --ks "$K/key.jks" --ks-key-alias glylight --ks-pass "file:$K/password" --out "$D/GlyLight-3.0.0.apk" "$T/aligned.apk"
"$BT/apksigner" verify --verbose --print-certs "$D/GlyLight-3.0.0.apk"
"$BT/zipalign" -c 4 "$D/GlyLight-3.0.0.apk"
echo "$D/GlyLight-3.0.0.apk"
