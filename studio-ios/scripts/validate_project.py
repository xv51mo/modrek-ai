"""Validate checked-in project components without claiming an Xcode build."""
from pathlib import Path
import json
import plistlib
import struct

root = Path(__file__).resolve().parents[1]
assert (root / 'project.yml').exists()
info = plistlib.loads((root / 'Config/Info.plist').read_bytes())
assert info['CFBundleLocalizations'] == ['ar','en']
assert info['NSPhotoLibraryAddUsageDescription']
assert info['WatadAPIBaseURL'] == '$(WATAD_API_BASE_URL)'
assert info['NSAppTransportSecurity'].get('NSAllowsArbitraryLoads', False) is False
assert plistlib.loads((root/'Config/AppleSignIn.entitlements').read_bytes())['com.apple.developer.applesignin'] == ['Default']
manifest = plistlib.loads((root/'App/PrivacyInfo.xcprivacy').read_bytes())
assert manifest['NSPrivacyTracking'] is False
assert any('CA92.1' in item['NSPrivacyAccessedAPITypeReasons'] for item in manifest['NSPrivacyAccessedAPITypes'])
iconset = root/'App/Assets.xcassets/AppIcon.appiconset'
icons = json.loads((iconset/'Contents.json').read_bytes())
assert len(icons['images']) == 1
header = (iconset/icons['images'][0]['filename']).read_bytes()[:26]
assert header[:8] == b'\x89PNG\r\n\x1a\n'
width, height, bit_depth, color = struct.unpack('>IIBB', header[16:26])
assert (width, height, bit_depth, color) == (1024, 1024, 8, 2)
sources = list((root/'App').glob('*.swift')) + list((root/'Core').glob('*.swift'))
assert sum('@main' in file.read_text() for file in sources) == 1
print('iOS metadata, icon, privacy manifest and signing template checks passed (not an Xcode build).')
