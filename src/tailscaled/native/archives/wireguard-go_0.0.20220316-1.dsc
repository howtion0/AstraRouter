-----BEGIN PGP SIGNED MESSAGE-----
Hash: SHA256

Format: 3.0 (quilt)
Source: wireguard-go
Binary: wireguard-go, golang-golang.zx2c4-wireguard-dev
Architecture: any all
Version: 0.0.20220316-1
Maintainer: Debian Go Packaging Team <team+pkg-go@tracker.debian.org>
Uploaders: John Goerzen <jgoerzen@complete.org>
Homepage: https://git.zx2c4.com/wireguard-go/about/
Standards-Version: 4.6.1
Vcs-Browser: https://salsa.debian.org/go-team/packages/wireguard-go
Vcs-Git: https://salsa.debian.org/go-team/packages/wireguard-go.git
Testsuite: autopkgtest-pkg-go
Build-Depends: debhelper-compat (= 13), dh-golang, golang-go (>= 2:1.18~0), golang-golang-x-crypto-dev, golang-golang-x-net-dev, golang-golang-x-sys-dev
Package-List:
 golang-golang.zx2c4-wireguard-dev deb golang optional arch=all
 wireguard-go deb golang optional arch=any
Checksums-Sha1:
 265207616436bbae6f5b13cccf1763543700122c 128313 wireguard-go_0.0.20220316.orig.tar.gz
 665c7bc0aa4aa041d4b9a423a2cb3b54d9f18dc3 3088 wireguard-go_0.0.20220316-1.debian.tar.xz
Checksums-Sha256:
 3b9567cf0c3c0736e63deb5cc35e2081151d2df016fa0412aab1303bc7aa3dde 128313 wireguard-go_0.0.20220316.orig.tar.gz
 b05c3a1f17a98d002d266c35b68df291f9748eab30503ff1db4be041ad0705d2 3088 wireguard-go_0.0.20220316-1.debian.tar.xz
Files:
 5bfcfccf8fc7396ae4a56fb8e1413926 128313 wireguard-go_0.0.20220316.orig.tar.gz
 f0bd7df31de816701e38fbb7ba66b01b 3088 wireguard-go_0.0.20220316-1.debian.tar.xz
Go-Import-Path: golang.zx2c4.com/wireguard

-----BEGIN PGP SIGNATURE-----

iIYEARYIAC4WIQSRhdT1d2eu7mxV1B5/RPol6lUUywUCYwRSzRAcemhzakBkZWJp
YW4ub3JnAAoJEH9E+iXqVRTL/e0A/0Om1WUK8QyFWDyDcQTThaBdoZ1lqjpQH8D6
xbD8imrJAP4koF5DeX3px9wSimCnvZP433PUs6r1yUivbLtemaPLAA==
=7Caf
-----END PGP SIGNATURE-----
