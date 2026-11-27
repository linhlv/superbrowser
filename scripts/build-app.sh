#!/usr/bin/env bash
# Build Superbrowser.app (Electron, signed with your Apple Development certificate, else a local "Superbrowser Dev" one). Usage: scripts/build-app.sh [--install]
# Output: build/Superbrowser-darwin-arm64/Superbrowser.app; --install copies it to /Applications (removing an older
# copy in ~/Applications, where earlier versions installed it).
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

INSTALL=0
case "${1:-}" in
  "") ;;
  --install) INSTALL=1 ;;
  *) echo "usage: $0 [--install]" >&2; exit 2 ;;
esac

[ -d node_modules ] || npm ci
npm test
rm -rf dist
npm run build

# Only the bundled output goes into the app; esbuild already inlined everything but electron.
STAGE="$ROOT/build/stage"
rm -rf "$STAGE"
mkdir -p "$STAGE"
cp -R dist "$STAGE/dist"
# productName sets the app name and so the userData dir (~/Library/Application Support/Superbrowser),
# the same one `npm start` uses.
node -e '
  const root = require(process.argv[1]);
  const pkg = { name: root.name, productName: root.productName, version: root.version, main: root.main };
  require("fs").writeFileSync(process.argv[2], JSON.stringify(pkg, null, 2) + "\n");
' "$ROOT/package.json" "$STAGE/package.json"

ELECTRON_VERSION="$(node -p 'require("electron/package.json").version')"
npx --no-install electron-packager "$STAGE" Superbrowser \
  --platform=darwin --arch=arm64 \
  --electron-version="$ELECTRON_VERSION" \
  --app-bundle-id=dev.superbrowser.app \
  --icon="$ROOT/resources/icon.icns" \
  --usage-description.Camera="Websites you allow can use your camera, for example Google Meet." \
  --usage-description.Microphone="Websites you allow can use your microphone, for example Google Meet." \
  --usage-description.LocalNetwork="Websites can reach devices on your local network, for example a Home Assistant at 192.168.x.x." \
  --out="$ROOT/build" --overwrite --prune --quiet

# Signing must give every build the same identity, or macOS forgets what it allowed Superbrowser (an ad-hoc signature
# changes with every build).
# - An "Apple Development" certificate (a free Apple ID team, made in Xcode › Settings › Accounts › Manage
#   Certificates) is preferred: its Team ID is what the keychain's partition list accepts across builds, so the
#   "Superbrowser Safe Storage" key (cookies, saved passwords) isn't asked for again after each reinstall. Of several,
#   the valid one that expires last; SUPERBROWSER_SIGN_IDENTITY (a name or SHA-1) overrides.
# - Otherwise a self-signed "Superbrowser Dev" identity, made here once in the login keychain. Screen Recording, camera
#   and microphone survive rebuilds with it, but without a Team ID the keychain asks for its password after each one.
IDENTITY="${SUPERBROWSER_SIGN_IDENTITY:-}"
if [ -z "$IDENTITY" ]; then
  IDENTITY="$(node -e '
    const { execFileSync } = require("child_process");
    const { X509Certificate } = require("crypto");
    const run = (...a) => execFileSync("security", a, { encoding: "utf8" });
    const valid = new Set([...run("find-identity", "-v", "-p", "codesigning").matchAll(/\b([0-9A-F]{40}) "Apple Development: /g)].map((m) => m[1]));
    let best = null;
    for (const m of run("find-certificate", "-a", "-Z", "-p", "-c", "Apple Development:").matchAll(/SHA-1 hash: ([0-9A-F]{40})[\s\S]*?(-----BEGIN CERTIFICATE-----[\s\S]*?-----END CERTIFICATE-----)/g)) {
      if (!valid.has(m[1])) continue;
      const until = Date.parse(new X509Certificate(m[2]).validTo);
      if (!best || until > best.until) best = { hash: m[1], until };
    }
    process.stdout.write(best ? best.hash : "");
  ' 2>/dev/null || true)"
fi
if [ -z "$IDENTITY" ]; then
  IDENTITY="Superbrowser Dev"
fi
if [ "$IDENTITY" = "Superbrowser Dev" ] && ! security find-identity -p codesigning | grep "\"$IDENTITY\"" >/dev/null; then # not -q: no SIGPIPE under pipefail
  echo "Creating the \"$IDENTITY\" code-signing identity in your login keychain (once)..." >&2
  CERT_DIR="$(mktemp -d)"
  trap 'rm -rf "$CERT_DIR"' EXIT
  printf '%s\n' '[req]' 'distinguished_name = dn' 'x509_extensions = ext' 'prompt = no' '[dn]' "CN = $IDENTITY" \
    '[ext]' 'basicConstraints = critical,CA:false' 'keyUsage = critical,digitalSignature' \
    'extendedKeyUsage = critical,codeSigning' >"$CERT_DIR/cert.cnf"
  # The system LibreSSL: a newer OpenSSL writes a PKCS#12 that `security import` can't read.
  /usr/bin/openssl req -x509 -newkey rsa:2048 -nodes -days 7300 -config "$CERT_DIR/cert.cnf" \
    -keyout "$CERT_DIR/key.pem" -out "$CERT_DIR/cert.pem" 2>/dev/null
  /usr/bin/openssl pkcs12 -export -inkey "$CERT_DIR/key.pem" -in "$CERT_DIR/cert.pem" -name "$IDENTITY" \
    -out "$CERT_DIR/id.p12" -passout pass:superbrowser
  security import "$CERT_DIR/id.p12" -k "$HOME/Library/Keychains/login.keychain-db" -P superbrowser -T /usr/bin/codesign
  rm -rf "$CERT_DIR"
  trap - EXIT
fi

APP="$ROOT/build/Superbrowser-darwin-arm64/Superbrowser.app"
echo "Signing with $IDENTITY" >&2
codesign --force --deep --sign "$IDENTITY" "$APP"
codesign --verify --deep --strict "$APP"
FINAL="$APP"

if [ "$INSTALL" = 1 ]; then
  osascript -e 'quit app "Superbrowser"' >/dev/null 2>&1 || true
  rm -rf "/Applications/Superbrowser.app"
  cp -R "$APP" "/Applications/Superbrowser.app"
  rm -rf "$HOME/Applications/Superbrowser.app"
  FINAL="/Applications/Superbrowser.app"
fi

echo "$FINAL"
