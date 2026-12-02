# Buzz! Messenger v0.5.0

## What's new

- Read and send Zalo messages directly in Buzz!. Open several conversations at once, with a separate draft in each window. The selected window receives live updates from the Zalo Web session.
- View Zalo photos, play voice messages, download attached files, and see Zalo emoji and animated stickers in the chat history.
- Use the plus button in the Zalo tab to find a contact by Vietnamese phone number and send a friend request when Zalo provides that option.
- The contact list puts the status dot beside the name. A yellow dot indicates that Zalo reported the contact online.
- If you’re already signed in to VN 360 Plus or Zalo, you can sign in to Messenger from its tab.

## Storage change (since 0.3.0) - please read

- Buzz no longer uses the system key store (Keychain, DPAPI, GNOME Keyring/KWallet). Saved sign-ins, cookies and history are still encrypted with AES-256-GCM, but the key is kept in the same app data folder. **Anyone who can read that folder can decrypt it.** Do not save sign-ins on a shared computer.
- Updating from 0.2.x or earlier: **sign in again once.** Older data is not imported; the old encrypted files stay on disk.

## Tiếng Việt

- Đọc và gửi tin Zalo ngay trong Buzz!. Có thể mở nhiều cửa sổ hội thoại, mỗi cửa sổ giữ bản nháp riêng. Cửa sổ đang chọn nhận cập nhật trực tiếp từ phiên Zalo Web.
- Xem ảnh, nghe tin thoại, tải tệp đính kèm và xem emoji, sticker động của Zalo trong lịch sử chat.
- Bấm nút **+** ở tab Zalo để tìm bằng số điện thoại Việt Nam và gửi lời mời khi Zalo cho phép kết bạn.
- Chấm trạng thái nằm cạnh tên liên hệ. Chấm vàng xuất hiện khi Zalo báo liên hệ online.
- Khi đã đăng nhập VN 360 Plus hoặc Zalo, có thể đăng nhập Messenger ngay trong tab Messenger.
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
