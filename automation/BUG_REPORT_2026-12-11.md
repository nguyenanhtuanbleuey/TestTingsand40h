# Sai lệch tiến độ LinkedIn Learning và HIEC sau hơn 48 giờ

Thời điểm kiểm tra: 19:02 ngày 11/12/2026 (giờ Việt Nam). Môi trường: tài khoản test HIEC `member.hiec.com.vn` và LinkedIn Learning. Bằng chứng: `work/hiec-automation/state.json`, `completion-audit.json`, `automation.log`, và bảng **EC Points → View details** đọc trực tiếp trên HIEC. Không thay đổi dữ liệu giờ/điểm.

## Kết quả quan sát

| Khóa | LinkedIn Learning | HIEC lúc 19:02 ngày 11/12 | Sai lệch |
| --- | --- | --- | --- |
| [Finding Problems Worth Solving](https://www.linkedin.com/learning/finding-problems-worth-solving-identify-impactful-problems-align-your-passion-and-use-ai-to-create-scalable-so) | `Completed 12/9/2026` được xác nhận lúc 17:32 ngày 09/12. Audit sau đó: 22/22 video và mục bắt buộc `Viewed`. | `In Progress 95%`, 1.04 learning hours, completed date `-`. | Chưa chuyển sang `Completed` sau khoảng 49 giờ 30 phút. |
| [SAP S/4HANA: Intermediate Skills and Workflows](https://www.linkedin.com/learning/sap-s-4hana-intermediate-skills-and-workflows) | `Completed 12/9/2026` được xác nhận lúc 18:15 ngày 09/12. Audit sau đó: 32/32 video và mục bắt buộc `Viewed`. | Không có dòng khóa trong 34 bản ghi HIEC ở cả 4 trang bảng chi tiết. | Chưa được ghi nhận sau khoảng 48 giờ 47 phút. |
| [dbt Essential Training](https://www.linkedin.com/learning/dbt-essential-training) | `Completed 12/8/2026` được xác nhận lúc 22:50 ngày 08/12. Audit: 44/44 mục bắt buộc, gồm 39/39 video, `Viewed`; Certificate khả dụng. | `In Progress 95%`, 1.95 learning hours, completed date `-`. | Trạng thái HIEC không đồng bộ sau hơn 68 giờ. |

EC Points HIEC hiển thị **45.34h learning hours, 45.34 points, 25 completed courses** trong tháng 12; bảng Platform Learning Share hiển thị 61.1h LinkedIn Learning. Đây là số liệu HIEC thực tế, không phải 712 phút video mới mà runner ghi cho ngày 09/12. Việc HIEC đã ghi nhận một phần giờ không giải quyết sai lệch trạng thái và khóa SAP bị thiếu.

## Cách tái hiện

1. Trong LinkedIn Learning của tài khoản test, mở Learning History và xác nhận ba khóa trên có dòng `Completed` cùng ngày nêu trong bảng; mở ToC để xác nhận các video và bài đọc bắt buộc đều `Viewed`.
2. Sau ít nhất 48 giờ từ thời điểm hoàn thành, đăng nhập HIEC, mở `EC Points → View details → All`.
3. Tìm từng tiêu đề ở cả bốn trang của bảng và so sánh trạng thái, ngày hoàn thành, số giờ với Learning History.

Kỳ vọng: HIEC có bản ghi và trạng thái `Completed` cho các khóa LinkedIn đã hoàn thành sau lịch đồng bộ hằng ngày. Thực tế: hai khóa vẫn `In Progress`, một khóa không xuất hiện. Cần dev kiểm tra luồng đồng bộ trạng thái/định danh khóa; chưa có bằng chứng về nguyên nhân gốc. Chưa gửi báo cáo vì chưa xác định kênh liên hệ dev trong dự án.
