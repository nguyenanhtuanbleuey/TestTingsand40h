# Chứng chỉ HTTPS HIEC hết hạn, chặn automation

Thời điểm xác minh: 07:40 ngày 14/12/2026 (giờ Việt Nam). Môi trường test: `https://member.hiec.com.vn/ec/ec-points`.

## Bằng chứng

- `curl.exe -I --max-time 15 https://member.hiec.com.vn/ec/ec-points` trả mã 1: `SEC_E_CERT_EXPIRED (0x80090328) - The received certificate has expired.`
- Review trong runner lúc 19:03 ngày 13/12 trả `page.goto: net::ERR_CERT_DATE_INVALID` tại cùng URL.
- Scheduled Task `HIEC EC Points Review 1900` ngày 13/12 không đọc được số giờ/điểm mới. Giá trị xác minh gần nhất lúc 19:00 ngày 12/12 là 45.91h và 45.91 điểm.
- Scheduled Task học 07:00 ngày 14/12 không có lượt mới; khi HIEC HTTPS chưa hợp lệ, automation không thể đọc baseline/chọn khóa qua giao diện HIEC.

## Cách tái hiện và kỳ vọng

Trên máy test với ngày hệ thống đúng, mở `https://member.hiec.com.vn/ec/ec-points` hoặc chạy lệnh `curl` trên. Kỳ vọng: TLS hợp lệ và trang EC Points tải bình thường. Thực tế: kiểm tra chứng chỉ thất bại. Cần kiểm tra, gia hạn và triển khai lại chứng chỉ/chuỗi chứng chỉ cho `member.hiec.com.vn`, rồi chạy lại review và lượt học. Không tắt kiểm tra HTTPS để vượt lỗi.

Chưa gửi báo cáo vì dự án chưa xác định kênh nhận của dev.
