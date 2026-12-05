# Buzz! Messenger v0.5.4

## What's new

- Zalo: fixed the hidden Zalo session getting stuck on "Đang đăng nhập..." after a reload, which stopped new messages, history and sending. It now finishes sign-in, recovers from the "Kích hoạt" (single tab) screen and no longer hangs while the page changes.
- VN360Plus: BUZZ and new messages now shake and play the sound again. The server now uses UUID message ids; the app compared them as numbers, so it never noticed a new message. Fixes opening a chat window for incoming messages too.
- Zalo: opening a contact now scrolls Zalo's single hidden session to that person and clicks them, even when their row is not currently rendered.
- Messenger: messages are now ordered by their time even when some have no time yet; old messages re-read later no longer sink to the end as the "newest". Stale copies of an old message left at the end of a chat are removed.

## Storage change (since 0.3.0) - please read

- Buzz no longer uses the system key store (Keychain, DPAPI, GNOME Keyring/KWallet). Saved sign-ins, cookies and history are still encrypted with AES-256-GCM, but the key is kept in the same app data folder. **Anyone who can read that folder can decrypt it.** Do not save sign-ins on a shared computer.
- Updating from 0.2.x or earlier: **sign in again once.** Older data is not imported; the old encrypted files stay on disk.

## Tiếng Việt

- Zalo: sửa lỗi phiên Zalo ẩn kẹt ở "Đang đăng nhập..." sau khi tải lại, làm mất tin mới, lịch sử và gửi tin. Nay đăng nhập xong, tự xử lý màn "Kích hoạt" (một tab) và không bị treo khi trang đổi.
- VN360Plus: BUZZ và tin mới rung, kêu lại như cũ. Máy chủ nay dùng id UUID mà app so như số nên không nhận ra tin mới; cửa sổ tự mở khi có tin đến cũng chạy lại.
- Zalo: mở một người sẽ cuộn phiên Zalo ẩn duy nhất tới đúng người đó và bấm, kể cả khi dòng của họ chưa được vẽ.
- Messenger: tin được sắp theo giờ kể cả khi vài tin chưa rõ giờ; tin cũ đọc lại không còn nằm cuối như tin mới nhất. Bản sao thừa của tin cũ nằm cuối hội thoại được bỏ.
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
