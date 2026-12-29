# EC Points cập nhật sai tiến độ LinkedIn Learning

Trạng thái: đã có bằng chứng sai lệch theo từng khóa ngày 11/12/2026. Người dùng báo thêm sai lệch số liệu ngày 28/12/2026, đang chờ ảnh hoặc giá trị HIEC hiển thị để định lượng phần mới. Múi giờ trong báo cáo là Việt Nam (UTC+7).

## Môi trường và ảnh hưởng

- Tài khoản test trên `member.hiec.com.vn/ec/ec-points` được liên kết với LinkedIn Learning.
- Trang EC Points và bảng chi tiết được dùng để đối chiếu giờ, điểm, trạng thái và ngày hoàn thành khóa.
- Bản ghi thiếu hoặc giữ trạng thái `In Progress` làm dữ liệu EC Points sai so với tiến độ đã được LinkedIn Learning xác nhận. Chưa xác định lỗi ở bước thu thập, đối chiếu định danh khóa hay đồng bộ.

## Sai lệch đã xác minh lúc 19:02 ngày 11/12

| Khóa | Bằng chứng LinkedIn Learning | HIEC hiển thị | Sai lệch |
| --- | --- | --- | --- |
| [Finding Problems Worth Solving](https://www.linkedin.com/learning/finding-problems-worth-solving-identify-impactful-problems-align-your-passion-and-use-ai-to-create-scalable-so) | `Completed 12/9/2026`, xác nhận 17:32 ngày 09/12. Audit 22/22 video và mục bắt buộc `Viewed`. | `In Progress 95%`, 1.04 learning hours, chưa có ngày hoàn thành. | Chưa chuyển `Completed` sau khoảng 49 giờ 30 phút. |
| [SAP S/4HANA: Intermediate Skills and Workflows](https://www.linkedin.com/learning/sap-s-4hana-intermediate-skills-and-workflows) | `Completed 12/9/2026`, xác nhận 18:15 ngày 09/12. Audit 32/32 video và mục bắt buộc `Viewed`. | Không thấy trong 34 bản ghi ở 4 trang chi tiết. | Thiếu bản ghi sau khoảng 48 giờ 47 phút. |
| [dbt Essential Training](https://www.linkedin.com/learning/dbt-essential-training) | `Completed 12/8/2026`, xác nhận 22:50 ngày 08/12. Audit 39/39 video và 44/44 mục bắt buộc `Viewed`; Certificate khả dụng. | `In Progress 95%`, 1.95 learning hours, chưa có ngày hoàn thành. | Chưa chuyển `Completed` sau hơn 68 giờ. |

Ở lần đọc đó, HIEC hiển thị 45.34 giờ học, 45.34 điểm và 25 khóa hoàn thành trong tháng 12. Platform Learning Share hiển thị 61.1 giờ LinkedIn Learning. Đây là các giá trị đọc trên HIEC tại thời điểm nêu trên, không phải số liệu hiện tại.

## Tình trạng đối chiếu mới

- Lần đọc EC Points gần nhất thành công lúc 09:08 ngày 17/12 hiển thị 62.57 giờ và 62.57 điểm tháng 12. Chưa có ảnh chụp bảng chi tiết mới để quy phần tăng cho từng khóa.
- LinkedIn Learning đã xác nhận nhiều khóa hoàn thành sau ngày 17/12. Riêng ngày 25/12, ledger ghi 485 phút video mới từ các khóa đã được audit. Phút video trong ledger không được dùng làm số giờ/điểm HIEC kỳ vọng vì chưa có quy tắc đồng bộ được xác minh.
- Các lần review 19:00 ngày 25, 26, 27 và 28/12 đều trả `net::ERR_CONNECTION_TIMED_OUT` khi mở EC Points, trước màn hình đăng nhập. Kiểm tra HEAD lúc 20:26 ngày 28/12 cũng timeout sau 8 giây. Vì vậy chưa thể đo sai lệch tổng giờ/điểm mới mà người dùng vừa báo.
- Lượt kiểm thử tiếp theo ngày 29/12 ghi 539 phút video LinkedIn mới. Audit xác nhận `Cloud Native Platform Engineering by Pearson` có 75/75 mục Viewed và `Building Agentic AI by Pearson` có 25/25 mục Viewed; cả hai hiển thị `Completed 12/29/2026` trong Learning History. Task HIEC review lúc 19:00 ngày 29/12 vẫn lỗi `ERR_CONNECTION_TIMED_OUT`, nên chưa thể xác minh giờ/điểm sau lượt này. Chỉ đối chiếu đồng bộ sau khi HIEC truy cập được và qua lịch cập nhật dữ liệu của hệ thống.

## Cách tái hiện và điều cần dev kiểm tra

1. Mở LinkedIn Learning History của tài khoản test, tìm ba khóa trong bảng và xác nhận `Completed` cùng ngày nêu trên.
2. Mở từng khóa và xác nhận các video và mục bắt buộc có dấu `Viewed`.
3. Mở HIEC `EC Points → View details → All`, tìm từng khóa ở tất cả trang và so sánh trạng thái, ngày hoàn thành, learning hours và điểm.
4. Kiểm tra log đồng bộ theo tài khoản test, URL/slug khóa, thời điểm hoàn thành và quy tắc tính giờ/điểm. Kiểm tra thêm lỗi truy cập EC Points đang cản trở đối chiếu sau ngày 17/12.

Kỳ vọng: khóa đã hoàn thành trên LinkedIn được ghi nhận đúng trạng thái, ngày và giờ theo quy tắc HIEC. Thực tế đã xác minh: hai khóa còn `In Progress` và một khóa vắng trong bảng sau hơn 48 giờ. Tổng giờ/điểm mới ngày 28/12 vẫn cần giá trị HIEC thực tế để xác định mức sai lệch.

Nguồn bằng chứng trong workspace: `automation/BUG_REPORT_2026-12-11.md`, `automation/BUG_REPORT_HIEC_AVAILABILITY_2026-12-18.md`, `COURSE_EXPERIENCE.md` và `work/hiec-automation/completion-audit*.json`. Không đính kèm cookie, token hoặc dữ liệu đăng nhập.
