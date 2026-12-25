#!/bin/bash
# Offline, local ad hoc build for Apple Silicon. Never replace an existing .app.
set -euo pipefail
if [[ "$#" -gt 1 ]]; then echo "用法：$0 [新应用路径.app]" >&2; exit 64; fi
SOURCE="$(cd "$(dirname "$0")" && pwd -P)"
WORK="$(cd "$SOURCE/.." && pwd -P)"
BUILD="$WORK/build"
DEST="${1:-$BUILD/星笺 2.app}"
if [[ "$DEST" != *.app ]]; then echo "目标路径需以 .app 结尾。" >&2; exit 64; fi
if [[ "$DEST" != /* ]]; then DEST="$PWD/$DEST"; fi
if [[ "$#" == 0 ]]; then
    n=2
    while [[ -e "$DEST" || -L "$DEST" ]]; do
        DEST="$BUILD/星笺 $n.app"
        n=$((n+1))
    done
fi
if [[ -e "$DEST" || -L "$DEST" ]]; then
    echo "已有同名文件，请指定新的目标路径。$DEST" >&2
    exit 73
fi
cd "$SOURCE"
SDK="${SDKROOT:-/Library/Developer/CommandLineTools/SDKs/MacOSX26.5.sdk}"
if [[ ! -d "$SDK" ]]; then SDK="$(xcrun --sdk macosx --show-sdk-path)"; fi
for f in catalog/starter.json engine/provider.mjs engine/catalog.mjs engine/library.mjs site/src/contact.mjs mac/Main.swift mac/Info.plist art/Icon.png bin/node bin/LICENSE app-src.js picker.js ui/index.html engine/run.mjs site/package.json node_modules/esbuild/bin/esbuild; do
    if [[ ! -f "$f" ]]; then echo "构建文件缺失：$f" >&2; exit 66; fi
done
plutil -lint mac/Info.plist
mkdir -p "$BUILD" "$(dirname "$DEST")"
STAGE="$(mktemp -d "$BUILD/assemble.XXXXXXXX")"
APP="$STAGE/星笺 2.app"
RES="$APP/Contents/Resources"
ICON="$STAGE/AstroDesk.iconset"
mkdir -p "$APP/Contents/MacOS" "$RES/bin" "$RES/engine" "$ICON"
cp -X mac/Info.plist "$APP/Contents/"
cp -X engine/*.mjs "$RES/engine/"
cp -X bin/node bin/LICENSE "$RES/bin/"
ICON_SUM="$(shasum -a 256 art/Icon.png | cut -d' ' -f1)"
ICON_CACHE="$BUILD/AstroDesk-$ICON_SUM.icns"
if [[ ! -f "$ICON_CACHE" ]]; then
    for size in 16 32 128 256 512; do
        twice=$((2 * size))
        sips -z "$size" "$size" art/Icon.png --out "$ICON/icon_${size}x${size}.png" >/dev/null
        sips -z "$twice" "$twice" art/Icon.png --out "$ICON/icon_${size}x${size}@2x.png" >/dev/null
    done
    iconutil -c icns -o "$STAGE/Icon.icns" "$ICON"
    cp -nX "$STAGE/Icon.icns" "$ICON_CACHE"
fi
cp -X "$ICON_CACHE" "$RES/AstroDesk.icns"
swiftc -O -sdk "$SDK" -target arm64-apple-macosx14.0 -parse-as-library \
    -module-cache-path "$BUILD/swift-modules" mac/Main.swift -o "$APP/Contents/MacOS/AstroDesk"

# Exclude development-only dependencies and symlinks; keep their license notices.
bin/node --input-type=module - "$RES" <<'JS'
import fs from 'node:fs';
import path from 'node:path';
const base = process.argv[2];
const excluded = new Set(['lucide','esbuild','@esbuild','@tiptap']);
for (const dir of ['site','ui','catalog','node_modules']) {
    fs.cpSync(dir, path.join(base,dir), {
        recursive:true,
        force:false,
        errorOnExist:true,
        filter(file) {
            const name = path.basename(file);
            if (['.DS_Store','.git','.bin','.package-lock.json','.cache','.vite','.vite-temp','.astro'].includes(name)) return false;
            if (dir==='site' && ['dist','node_modules'].includes(name)) return false;
            if (dir==='ui' && name==='app.js') return false;
            if (dir==='node_modules' && excluded.has(path.relative(dir,file).split(path.sep)[0])) return false;
            if (fs.lstatSync(file).isSymbolicLink()) throw Error('不能打包符号链接：'+file);
            return true;
        }
    });
}
for (const mod of excluded) {
    const from=path.join('node_modules',mod);
    if (!fs.existsSync(from)) continue;
    for (const rel of fs.readdirSync(from,{recursive:true})) {
        if (!/license|notice|copying/i.test(path.basename(rel))) continue;
        const src=path.join(from,rel);
        if (!fs.lstatSync(src).isFile()) continue;
        const dest=path.join(base,'Licenses',mod,rel);
        fs.mkdirSync(path.dirname(dest),{recursive:true});
        fs.copyFileSync(src,dest,fs.constants.COPYFILE_EXCL);
    }
}
JS
PATH="$SOURCE/bin:$PATH" node_modules/esbuild/bin/esbuild app-src.js --format=iife --target=safari17 \
    --bundle --define:__ASTRODESK_QA__="${ASTRODESK_QA:-false}" --minify --legal-comments=inline --outfile="$RES/ui/app.js"

# Leave the upstream Node executable byte-identical, including its vendor signature.
cmp -s bin/node "$RES/bin/node"
codesign --display "$RES/bin/node"
while IFS= read -r -d '' file; do
    # fsevents ships an unsigned x86 slice beside its arm64 slice.
    if [[ "$file" == */fsevents/fsevents.node ]] && ! codesign --verify --strict "$file" 2>/dev/null; then
        codesign --force --sign - --timestamp=none "$file"
    fi
    codesign --verify --strict "$file"
done < <(find "$RES/node_modules" -type f \( -name '*.node' -o -name '*.dylib' \) -print0)
codesign --force --sign - --timestamp=none "$APP"
codesign --verify --deep --strict "$APP"
# mkdir atomically reserves the previously unoccupied name.
mkdir "$DEST"
mv "$APP/Contents" "$DEST/"
rmdir "$APP"
codesign --verify --deep --strict --verbose=2 "$DEST"
printf '构建完成  %s\n' "$DEST"
