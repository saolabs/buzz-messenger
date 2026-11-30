# Buzz! Messenger v0.3.0

## What's new

- A new home window to choose a chat service.
- VN 360plus chat: sign in with your vn360plus.com account, see friends, chat and send BUZZ! in a classic window.
- Zalo: opens Zalo's own web chat (chat.zalo.me) inside the app.
- English is the default language; branded About window.
- Fixed duplicate, misplaced and mis-attached Messenger messages; opened threads are marked as seen.

## Storage change - please read

- Buzz no longer uses the system key store (Keychain, DPAPI, GNOME Keyring/KWallet). Saved sign-ins, cookies and history are still encrypted with AES-256-GCM, but the key is kept in the same app data folder. **Anyone who can read that folder can decrypt it.** Do not save sign-ins on a shared computer.
- **Sign in again once after updating.** Data from earlier versions is not imported; the old encrypted files stay on disk.

## Tiếng Việt

- Màn hình chính mới để chọn dịch vụ chat; thêm chat VN 360plus (có BUZZ!) và mở Zalo web trong ứng dụng.
- Sửa tin nhắn Messenger bị lặp, sai chỗ, gắn nhầm; mặc định tiếng Anh.
- **Đổi cách lưu:** không còn dùng Keychain/kho khóa hệ điều hành. Khóa giải mã nằm cùng thư mục với dữ liệu, ai đọc được thư mục đó thì giải mã được; đừng lưu đăng nhập trên máy dùng chung. **Cập nhật xong cần đăng nhập lại một lần.**

## Verification and limits

- Core tests, type checks and offline Electron fixtures pass. Automated fixtures do not establish delivery to real recipients.
- macOS builds are **ad-hoc signed, not notarized**; Windows builds are unsigned. See the [install commands on vn360plus.com](https://vn360plus.com/tai-ve).

## Download

Choose the installer for your computer. Node.js, npm, and source builds are not required.

| Computer | File |
| --- | --- |
| Windows, Intel/AMD 64-bit | `win-x64-setup.exe` (installer) or `win-x64-portable.exe` (no installation) |
| Mac with Apple Silicon | `mac-arm64.dmg` or `mac-arm64.zip` |
| Mac with Intel processor | `mac-x64.dmg` or `mac-x64.zip` |
| Linux, Intel/AMD 64-bit | `linux-x86_64.AppImage` or `linux-amd64.deb` (Debian/Ubuntu) |

Every filename starts with `buzz-messenger-<version>-`. Checksums are included in `SHA256SUMS.txt`.

On macOS, open the DMG and drag the app to Applications, or unzip the ZIP. On Windows, run the setup file or launch the portable executable. On Linux, make the AppImage executable before opening it, or install the DEB with your package manager.

The app is under development. A successful package build does not confirm every Messenger feature on each platform. Windows builds are currently unsigned.

## Tiếng Việt

Chọn file theo hệ điều hành và bộ xử lý trong bảng trên, tải về và cài/mở ứng dụng. Không cần Node.js, npm hoặc tự build. `arm64` dành cho Mac Apple Silicon; `x64` dành cho bộ xử lý Intel/AMD. Xem [hướng dẫn tiếng Việt](https://github.com/saolabs/buzz-messenger/blob/main/docs/HUONG-DAN.md).
