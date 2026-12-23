# Tồn kho cho sale

Web app xem tồn kho, đặt hàng và cảnh báo sắp hết. Chạy trên Cloudflare Workers + D1.

- **Tồn thực tế**: số đang nằm trong kho.
- **Đã đặt**: tổng các đơn chờ xuất.
- **Còn bán được** = Tồn thực tế − Đã đặt. Cảnh báo dựa trên số này và mức cảnh báo của từng mặt hàng.
- Đặt đơn thì giữ hàng; bấm "Xuất kho" mới trừ tồn thực tế; hủy đơn thì trả hàng lại.

| Vai trò | Quyền |
|---|---|
| Chỉ xem | Xem số tồn; không thấy đơn hàng và tên khách |
| Sale | Xem tồn và mọi đơn; tạo đơn; sửa, hủy đơn của mình |
| Thủ kho | Thêm: nhập, xuất, kiểm kê, xuất đơn, quản lý danh mục |
| Quản trị | Thêm: nhân viên, mã số, cho phép đặt vượt |

## Tạo link công khai

1. Vào [Cloudflare](https://dash.cloudflare.com/?to=/:account/workers-and-pages), mục **Workers & Pages** → **Create application** → **GitHub**.
2. Cho phép Cloudflare truy cập kho mã `ton-kho`, rồi chọn kho mã đó.
3. Giữ nguyên các ô, bấm **Save and Deploy**. Nơi lưu dữ liệu được tạo tự động.
4. Mở ứng dụng vừa tạo → **Settings** → **Variables and Secrets** → **Add**: loại **Secret**, tên `SETUP_KEY`, giá trị là một chuỗi dài tự đặt.
5. Mở link `https://ton-kho.<tên-của-bạn>.workers.dev`, nhập `SETUP_KEY` để tạo tài khoản quản trị, rồi vào mục Nhân viên để cấp mã số.

Người dùng chỉ cần link và mã số, không cần tài khoản GitHub hay Cloudflare. Kho mã này không chứa dữ liệu kho hàng.

## Phát triển
Sửa trong `src/`. `npm test` chạy kiểm tra trên máy chủ cục bộ. `npm run dev` cần file `.dev.vars` chứa `SETUP_KEY=...`.

## Giới hạn
Một kho. Mỗi đơn xuất một lần, không giao từng phần. Bản miễn phí của Cloudflare có hạn mức mỗi ngày; danh mục vài nghìn mã với nhiều người dùng có thể cần gói trả phí.

Đọc file Excel bằng [SheetJS](https://sheetjs.com) 0.18.5 (Apache 2.0), kèm trong `public/`.
