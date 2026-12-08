# HIEC EC Points ghi nhận thiếu giờ học LinkedIn Learning đã hoàn thành

Ngày kiểm tra: 08/12/2026, 08:40 giờ Việt Nam. Tài khoản test HIEC: `TuanNA1293`. Môi trường: `member.hiec.com.vn`.

## Kết quả quan sát

- Trên LinkedIn Learning, năm khóa dưới đây xuất hiện `Completed` trong Learning History ngày 05/12/2026. Runner chỉ ghi trạng thái này sau khi các video nội dung của từng khóa được LinkedIn đánh dấu `Viewed`.
- Lượt ngày 05/12 có 711 phút video mới được đánh dấu `Viewed`, vượt mốc 480 phút. `dbt Essential Training` vẫn `history_pending` nên **không** nằm trong năm khóa xác nhận hoàn thành.
- Tại HIEC `EC Points` lúc 08:40 ngày 08/12, thẻ `LEARNING HOURS (DEC)` là `0h`, `POINTS (DEC)` là `0`, `Completed courses` là `1`. Bảng chi tiết giờ học chỉ có một mục Level Up cũ, không có mục LinkedIn Learning. Kết quả giống lần đọc 0h/0 điểm lúc 08:26 ngày 05/12 và 08:22 ngày 07/12.
- Từ lúc xác nhận khóa cuối cùng đến lần đọc HIEC mới nhất đã hơn 60 giờ; HIEC mô tả LinkedIn Learning được cập nhật hằng ngày.
- Lượt review tự động lúc 19:00 ngày 08/12 thất bại với `AuthError` do HIEC chuyển profile automation về trang đăng nhập. Vì vậy chưa có số EC Points mới vào buổi tối; kết luận 0h/0 điểm vẫn dựa trên lần đọc thành công lúc 08:40.
- Sau khi đăng nhập lại bằng nút FPT, lượt `npm run review` lúc **19:50 ngày 08/12** đọc được `LEARNING HOURS (DEC): 0.67h`, `POINTS (DEC): 0.67`, `Completed courses: 1`. Đây là thay đổi so với 0h/0 điểm buổi sáng, nhưng vẫn thấp hơn mức tối đa 8h của 711 phút video mới đã được Viewed ngày 05/12. Cần đọc bảng chi tiết để xác định 0.67h đến từ khóa/nền tảng nào trước khi quy nguyên nhân.

| Khóa LinkedIn Learning | Xác nhận trong Learning History (giờ Việt Nam) |
| --- | --- |
| Insurance and the Sustainable Development Goals by SDG Academy | 05/12 15:42 |
| AI in the Retail Industry by AI Business School | 05/12 17:02 |
| AI in the Insurance Industry by AI Business School | 05/12 18:33 |
| Learning Power BI Service by Microsoft Press | 05/12 20:08 |
| Value-Based Selling: Win Better Clients by Mastering Outcome-Driven Selling Strategies That Elevate Your Worth | 05/12 20:25 |

## Kỳ vọng và sai lệch

Các khóa hoàn thành từ nền tảng LinkedIn Learning được HIEC liệt kê là hỗ trợ EC Points. Sau chu kỳ cập nhật hằng ngày, HIEC cần hiển thị giờ học/điểm từ các bản ghi LinkedIn tương ứng, áp dụng giới hạn 8 giờ/ngày theo quy tắc hệ thống. Lần đọc 19:50 hiển thị **0.67h, 0.67 điểm, Completed courses: 1** sau 711 phút video mới Viewed ngày 05/12; nguồn của 0.67h chưa được xác định từ bảng chi tiết. Cần kiểm tra luồng liên kết tài khoản, đồng bộ Learning History và bộ lọc ngày của job nhập dữ liệu; chưa xác định nguyên nhân.

## Cách tái hiện

1. Đăng nhập tài khoản test HIEC `TuanNA1293`; mở `https://member.hiec.com.vn/ec/ec-points`.
2. Đọc thẻ giờ học/điểm tháng 12, số khóa hoàn thành và bảng chi tiết giờ học.
3. Trên tài khoản LinkedIn Learning test đã liên kết, mở `My Content` → `Learning history`, tìm năm tên khóa và ngày `Completed` nêu trên.
4. Đối chiếu sau hơn 48 giờ kể từ lần xác nhận hoàn thành cuối cùng.

Nguồn bằng chứng nội bộ: `automation.log` (các dòng `Course confirmed in Learning History` ngày 05/12 và `Evening review` ngày 08/12), `state.json` (trạng thái từng khóa và phút video đã Viewed), quan sát giao diện HIEC lúc 08:40 và lượt review thành công lúc 19:50 ngày 08/12. Không đính kèm cookie, token hay profile Chrome.
