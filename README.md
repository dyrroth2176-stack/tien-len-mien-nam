# Tiến Lên Miền Nam

Game bài Tiến Lên Miền Nam chạy trên web và cài được lên điện thoại như một ứng dụng (PWA).

- **Đấu Máy:** chơi với 3 Bot, không cần mạng sau lần mở đầu tiên.
- **Phòng Online:** 2–4 người, vào bằng mã 6 số hoặc link mời (WebRTC P2P qua PeerJS).
- **Nhiều Tab:** thử nhiều người chơi trên cùng một máy.

## Cài lên điện thoại

- **Android (Chrome):** mở trang, bấm 📲 hoặc menu ⋮ → *Thêm vào màn hình chính*.
- **iPhone (Safari):** bấm *Chia sẻ* → *Thêm vào MH chính*.

## Cập nhật game bằng file HTML mới

1. Đổi tên file mới thành `index.html`.
2. Trong repo, bấm *Add file → Upload files*, thả file vào rồi *Commit changes*.
3. Chờ khoảng 1–2 phút. Ứng dụng trên điện thoại sẽ báo có bản mới khi mở lại.

Manifest, icon, chế độ ngoại tuyến và nút cài đặt được tự gắn vào file mới.
Các chỉnh sửa giao diện nằm trong `index.html` thì không, nên hãy sửa tiếp từ `index.html` trong repo.

## Cài đặt GitHub Pages (một lần)

Settings → Pages → Source: **GitHub Actions**.

## Phát triển

`python3 tools/build.py && python3 -m http.server -d _site`

PeerJS 1.5.4 được kèm trong `vendor/` theo giấy phép MIT.
