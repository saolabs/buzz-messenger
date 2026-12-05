# Buzz! Messenger v0.5.2

## What's new

- New messages from VN360Plus and Zalo now open that chat window automatically, even when you are not in the conversation (the window flashes the taskbar without taking focus).
- A BUZZ!!! takes priority: its window comes to the front, takes focus, shakes and plays the sound. For Zalo it also takes over the shared Zalo Web session so the message loads at once.
- A window opened by an incoming message now also plays the sound or shake for the message that opened it.

## Storage change (since 0.3.0) - please read

- Buzz no longer uses the system key store (Keychain, DPAPI, GNOME Keyring/KWallet). Saved sign-ins, cookies and history are still encrypted with AES-256-GCM, but the key is kept in the same app data folder. **Anyone who can read that folder can decrypt it.** Do not save sign-ins on a shared computer.
- Updating from 0.2.x or earlier: **sign in again once.** Older data is not imported; the old encrypted files stay on disk.

## Tiếng Việt

- Tin mới từ VN360Plus và Zalo tự mở cửa sổ chat với người đó, kể cả khi bạn đang không ở hội thoại ấy (nháy thanh tác vụ, không cướp focus).
- BUZZ!!! được ưu tiên: cửa sổ lên trước, nhận focus, rung và phát âm thanh. Với Zalo, cửa sổ còn giành phiên Zalo Web dùng chung để tin tải ngay.
- Cửa sổ mở vì tin đến cũng rung hoặc kêu cho chính tin đã mở nó.
- **Cách lưu (từ 0.3.0):** không dùng Keychain/kho khóa hệ điều hành. Khóa giải mã nằm cùng thư mục dữ liệu, ai đọc được thư mục đó thì giải mã được; đừng lưu đăng nhập trên máy dùng chung. Nâng từ 0.2.x trở xuống cần đăng nhập lại một lần.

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
