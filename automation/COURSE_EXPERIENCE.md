# Kinh nghiệm code automation theo khóa

Cập nhật: 2026-12-05 (giờ Việt Nam). Nguồn: `automation.log`, `state.json` đã lọc thông tin đăng nhập, các probe UI trong phiên test. Các số phút video là thời lượng đọc từ LinkedIn, **không phải giờ đã ghi nhận trên HIEC**. Lần đọc EC Points gần nhất trong log: **0h, 0 điểm, 1 khóa hoàn thành** vào tối 2026-12-04.

## Quy tắc đã kiểm chứng

- HIEC lọc nền tảng bằng nút có tên `LinkedIn Learning <số khóa>`; thẻ khóa có tiêu đề `h3`, thời lượng nằm ở dòng riêng trong thẻ. Nút `Start learning` trong drawer mở tab LinkedIn. Danh sách video dùng `a.classroom-toc-item__link`; dấu hoàn thành là `data-live-test-classroom-toc-item-completed`/`(Viewed)`.
- Thời lượng danh mục có thể gồm bài đọc. Đọc từng danh sách bài và loại `trailer`, `course format`, `format note`. Không tính khóa có 0 phút video nội dung, khóa đã xem một phần hoặc chỉ có video giới thiệu vào kế hoạch 480 phút.
- Mở khóa có thể tự phát trailer hoặc đánh dấu bài đầu; trạng thái `Viewed` cần đọc lại sau khi trang tải. Khi dừng Windows Task, xác nhận tiến trình Node đã thoát và lượt chạy không còn `running`.
- Ngày 2026-12-04: kế hoạch bốn khóa có 484 phút video chưa xem, nhưng hai player báo stall và chưa có dấu `Viewed` mới được xác nhận. Sáng 2026-12-05 `curl` vẫn bị reset khi tới `www.linkedin.com`, nhưng **Chrome Keshi và profile Playwright lại truy cập/phát được**; không được dùng lỗi `curl` làm kết luận khóa không thể phát. Phiên HIEC đã đăng nhập lại; EC Points vẫn 0h, 0 điểm, 1 khóa vào 08:26 ngày 2026-12-05. Chưa có bằng chứng đạt 8 giờ.
- Yêu cầu test: mọi khóa **được chọn** từ danh mục LinkedIn trên HIEC phải hoàn thành hết trên LinkedIn; mỗi ngày cần tối thiểu 480 phút nội dung mới. Sau khoảng 48 giờ từ bằng chứng hoàn thành, đọc EC Points. Nếu HIEC không ghi nhận, báo bug cho dev với log đã bỏ thông tin đăng nhập. Các khóa chỉ có bài đọc/trailer không được tính là đã test hoàn thành chỉ vì trailer `Viewed`.
- [LinkedIn Learning Help](https://www.linkedin.com/help/learning/answer/a1492905) nêu Certificate of Completion được tạo khi tất cả video của khóa hoàn thành; quiz và exercise file không bắt buộc. Cần kiểm tra các dấu xanh của từng video, rồi `Completed` trong Learning History hoặc certificate. Đây là tiêu chí hoàn thành khóa; giờ/điểm HIEC vẫn phải đọc riêng.
- Locator cấp khóa quan sát trong Chrome Keshi: `My Content` dẫn tới `/learning/me/my-library/in-progress`, tab `Learning history` dẫn tới `/learning/me/my-library/completed`; mỗi khóa hoàn thành nằm trong `.lls-card-detail-card` với `h3 > a` là tiêu đề và dòng `Completed <ngày>`. Menu của thẻ có `Download certificate`. Bỏ query `?u=...` khi ghi URL vào log.
- 14:15 ngày 2026-12-05: runner tiếp tục 6 khóa đã chọn, tổng còn 708 phút video chưa xem và phát đồng thời 2 bài. HIEC từ chối phiên đăng nhập khi runner lấy baseline, nhưng lần đọc EC Points lúc 08:26 cùng ngày trước khi chạy là 0h/0 điểm. Không ghi 708 phút là giờ đã học.
- 19:05 ngày 2026-12-05: `state.json` ghi 566,6 phút video nội dung mới đã `Viewed` trong ngày, vượt mục tiêu 480 phút ở mức video. Ba khóa đã được xác nhận `Completed` trong Learning History; một khóa còn `history_pending`, hai khóa còn `in_progress`. Đây chưa phải số giờ EC Points. Lượt review 19:00 không đọc được HIEC vì profile Playwright bị chuyển tới trang đăng nhập (`AuthError`); lần đọc HIEC gần nhất lúc 08:26 vẫn là 0h/0 điểm. Cần đăng nhập lại profile trước lần đối chiếu tiếp theo, rồi kiểm tra đồng bộ sau khoảng 48 giờ từ khi từng khóa hoàn thành.
- 20:25 ngày 2026-12-05: lượt chạy kết thúc với `dayNewMinutes: 711`, `targetMet: true`, 5/6 khóa `history_confirmed`; `dbt Essential Training` vẫn `history_pending`. Đây là 711 phút video được đánh dấu Viewed, không phải số giờ HIEC ghi nhận. Review 19:00 kết thúc lỗi `AuthError` (Windows Task result 1); không có số EC Points mới. Sáng 06/12 trước lịch 07:00, Windows Task học ở trạng thái `Ready`, không có lượt đang chạy.
- 07:02 ngày 2026-12-06: Windows Task học khởi chạy đúng lịch nhưng profile HIEC hết phiên (`AuthError` tại baseline và chọn khóa). Runner xác nhận `dbt Essential Training` vẫn `not_in_history`, chọn 0 khóa cho ngày 06/12, thiếu toàn bộ mục tiêu 480 phút và kết thúc `No course available to play`. Cần đăng nhập lại HIEC trong profile automation và chạy bù lượt ngày 06/12; không mở lượt trùng trước khi xác nhận Task cũ đã `Ready`.
- 10:33-10:38 ngày 2026-12-06: đăng nhập lại HIEC bằng `setup:hiec`; `review` và baseline xác nhận đọc được EC Points, vẫn **0h/0 điểm, 1 khóa**. Khởi chạy bù Windows Task lúc 10:33. Runner chọn bốn khóa mới với **480 phút video chưa xem theo kế hoạch** (154+67+188+71), bắt đầu phát hai bài đồng thời; bài đầu của eBPF đã `Viewed`, bài đầu SDG đang tiến thời gian phát. Đây chưa phải 8 giờ đã hoàn thành hay HIEC đã ghi nhận.

## Theo từng khóa

| Khóa | Quan sát kỹ thuật gần nhất | Trạng thái |
| --- | --- | --- |
| DevOps Foundations | Probe: 39 video, 189 phút; 7 bài đã `Viewed` tại thời điểm kiểm tra. | Đã xem một phần; loại khỏi kế hoạch mới. |
| Urban Futures | Đã phát trong profile Keshi trước runner; chưa đo số bài `Viewed` trong profile automation. | Đã xem một phần theo quan sát ban đầu. |
| Measuring Sustainable Development | Đã phát trong profile Keshi trước runner; chưa đo số bài `Viewed` trong profile automation. | Đã xem một phần theo quan sát ban đầu. |
| Insurance and the Sustainable Development Goals by SDG Academy | 19 video ở lần chạy đầu; trailer có thể tự đánh dấu `Viewed`. Ngày 05/12 runner xác nhận `Completed` trong Learning History (state: `history_confirmed`). | Đã xác minh hoàn thành trên LinkedIn; chờ HIEC đồng bộ. |
| dbt Essential Training | 39 video; lần đọc sau có 3 bài `Viewed`, 117 phút video nội dung. Bài `Meet the instructor` được đánh dấu trong lượt chạy bị dừng. 08:31 ngày 2026-12-05, lệnh `npm run lesson` phát hết `Introducing the course project` (122 giây) và ghi `markedViewed: true`. Đến 19:05 runner ghi `history_pending`; chưa có xác nhận `Completed` trong Learning History. | Có video; chờ xác minh hoàn thành. |
| Clinical Care for the Heart Failure Patient | Danh mục 146 phút nhưng probe chỉ có bài đọc và 0 phút video nội dung. Bản runner cũ ghi nhầm hoàn thành; bản ghi đó đã được sửa. | Chỉ bài đọc/trailer. |
| Breast Cancer Types, Treatment, and Survivorship Care | Danh mục 118 phút; chỉ thấy một clip định dạng ngắn, không có phút video nội dung. Bản runner cũ ghi nhầm hoàn thành; bản ghi đó đã được sửa. | Chỉ bài đọc/trailer. |
| Comprehensive Acute Stroke Care | Đã mở trong lượt chọn khóa đầu; chưa có log đủ để xác nhận thời lượng video. | Chưa kiểm tra đủ. |
| Dementia: Alzheimer's Disease Patient Care | Đã mở trong lượt chọn khóa đầu; chưa có log đủ để xác nhận thời lượng video. | Chưa kiểm tra đủ. |
| Mental Health Crisis Intervention and Support for Patients | Danh mục 147 phút, probe 0 phút video nội dung. | Chỉ bài đọc/trailer. |
| Infection Control | Danh mục 164 phút, probe 0 phút video nội dung. | Chỉ bài đọc/trailer. |
| AI in the Retail Industry by AI Business School | 17 video, 81 phút nội dung chưa xem tại lúc chọn. Video đầu từng báo stall; ngày 05/12 runner xác nhận `Completed` trong Learning History. | Đã xác minh hoàn thành trên LinkedIn; chờ HIEC đồng bộ. |
| Learning Power BI Service by Microsoft Press | 46 video, 185 phút nội dung chưa xem tại lúc chọn. Runner xác nhận `Completed` trong Learning History lúc 20:08 ngày 05/12. | Đã xác minh hoàn thành trên LinkedIn; chờ HIEC đồng bộ. |
| AI in the Insurance Industry by AI Business School | 17 video, 92 phút nội dung chưa xem tại lúc chọn. Ngày 05/12 runner xác nhận `Completed` trong Learning History. | Đã xác minh hoàn thành trên LinkedIn; chờ HIEC đồng bộ. |
| Value-Based Selling: Win Better Clients by Mastering Outcome-Driven Selling Strategies That Elevate Your Worth | 21 video, 126 phút nội dung chưa xem tại lúc chọn. Runner xác nhận cả 21 video `Viewed` và khóa `Completed` trong Learning History lúc 20:25 ngày 05/12. | Đã xác minh hoàn thành trên LinkedIn; chờ HIEC đồng bộ. |
| Managing Innovation and Technologies in the Extractive Industry by SDG Academy | Mở 10:33 ngày 06/12; 24 bài, 154 phút video chưa xem. Player bài `Introduction` chạy tới 112,8/296,1 giây lúc 10:38; chưa thấy dấu `Viewed` của bài này. | Có video; đang phát. |
| eBPF Essentials: Build and Run Your First eBPF Program | Mở 10:36 ngày 06/12; 22 bài, 67 phút video chưa xem. Bài đầu `Build and run your first eBPF program` được đánh dấu `Viewed` lúc 10:37. | Có video; đang phát. |
| Learning Power BI Desktop by Microsoft Press | Mở 10:36 ngày 06/12; kế hoạch 188 phút video chưa xem. Chưa tới lượt phát lúc 10:38. | Có video; đã chọn, đang chờ. |
| Asking Great Sales Questions: Discover the Science and Psychology behind Asking Smart Sales Questions That Truly Convert | Mở 10:37 ngày 06/12; kế hoạch 71 phút video chưa xem. Chưa tới lượt phát lúc 10:38. | Có video; đã chọn, đang chờ. |
| Turn Anxiety into Action with AI: A 10-Day Challenge; Transportation Management; Forecasting for Supply Chain Management; Organizational Management to Optimize Supply Chain Performance; Process Improvement and Optimization; Total Quality Management; Transportation Operations | Mở trong lượt chọn 06/12, mỗi khóa chỉ 2-7 phút video so với thời lượng danh mục 19-91 phút; runner ghi `no_video_content` và loại khỏi kế hoạch. | Chỉ bài đọc/trailer. |

## Việc cần kiểm chứng tiếp

1. Kiểm tra lại `dbt Essential Training` trong Learning History; không coi khóa hoàn thành cho tới khi có `history_confirmed` hoặc certificate.
2. Đăng nhập lại HIEC trong profile Playwright sau khi lượt chạy nhả profile; chạy review lại để lấy số giờ/điểm EC Points thực tế.
3. Với mỗi khóa mới được mở, thêm một dòng vào bảng ngay cả khi bị loại; ghi lý do và nguồn quan sát.
4. Sau 48 giờ từ khi khóa được xác minh hoàn thành, kiểm tra EC Points; nếu thiếu, chuẩn bị bug report cho dev với thời điểm, khóa, bằng chứng và sai lệch.
