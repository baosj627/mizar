# Project-local iOS device tools

Mizar retrieves the unmodified go-ios 1.3.2 executable from the upstream release.
The ZIP SHA-256 values are supplied by GitHub's release asset API; the executable
SHA-256 values were independently computed from those exact archives. Both are
checked before use. No Python installation or global npm installation is used.

Upstream: https://github.com/danielpaulus/go-ios/tree/v1.3.2
Release: https://github.com/danielpaulus/go-ios/releases/tag/v1.3.2
License: MIT, reproduced in LICENSE.go-ios. Upstream dependency declarations and
their individual licenses remain at https://github.com/danielpaulus/go-ios/blob/v1.3.2/go.mod.

The cached executable is a development tool on the computer; it is not linked
into or shipped inside the Mizar application. Mizar does not modify go-ios.

Windows USB connectivity uses Apple's Mobile Device Service. If absent, Mizar
downloads Apple's official iTunes installer (which includes Mobile Device
Support), verifies the pinned hash and its valid Apple Inc. Authenticode
signature, and opens its standard interactive installer. Windows elevation and
Apple's license screens remain visible. Mizar does not redistribute Apple's
installer in the source template, silently accept its license, or install a
replacement USB driver. Existing working Apple Devices / iTunes services are
reused. The downloaded installer stays in this project's ignored cache.

The Apple installer hash is recorded in Microsoft's winget-pkgs manifest linked
from manifest.json. Its download URL is hosted by Apple. This is only a way to
prepare USB connectivity; it does not change the IPA's signing or registered
device restrictions.
