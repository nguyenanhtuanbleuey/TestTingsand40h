# HIEC không truy cập được trong lượt kiểm thử 17–18/12/2026

Môi trường: tài khoản test HIEC tại `https://member.hiec.com.vn/ec/ec-points`, giờ Việt Nam. Báo cáo ghi hiện tượng truy cập từ máy kiểm thử và trình duyệt người dùng; chưa xác định nguyên nhân phía máy khách hay dịch vụ.

## Quan sát

| Thời điểm | Bằng chứng |
| --- | --- |
| 09:08 ngày 17/12 | Runner đọc thành công EC Points tháng 12: 62.57 giờ, 62.57 điểm. Đây là mốc HIEC cuối cùng đọc được trong lượt kiểm thử. |
| Sau 09:20 ngày 17/12 | `member.hiec.com.vn:443` nhiều lần từ chối kết nối. Người dùng xác nhận Chrome thường cũng không vào được HIEC. Có một khoảng truy cập ngắn gần 10:00 nhưng lượt chọn khóa không tìm được khóa đủ điều kiện. |
| 19:00 ngày 17/12 | Windows Task `HIEC EC Points Review 1900` thất bại: `page.goto: net::ERR_CONNECTION_REFUSED`. |
| 07:00–19:00 ngày 18/12 | Wrapper ngày 18/12 không tạo được lượt học vì HIEC không tải được; các lần HEAD bị timeout. |
| 19:00 ngày 18/12 | Task review thất bại: `page.goto: net::ERR_CONNECTION_TIMED_OUT` tại URL EC Points. |
| 07:00–20:50 ngày 19/12 | Task học khởi động nhưng không tạo run HIEC mới; kiểm tra HEAD tới EC Points vẫn timeout sau 7 giây dù Cloudflare WARP báo Connected/healthy. Task review 19:00 không chạy vì máy ngủ lúc đó; đã bật `WakeToRun` cho lượt sau. Chưa thể đọc giờ/điểm mới hoặc kiểm tra đồng bộ. |
| 07:00–19:39 ngày 20/12 | Task học tiếp tục chờ HIEC, không tạo run hoặc chọn khóa. HEAD tới EC Points timeout sau 6 giây. Máy ngủ từ 17:23 đến 19:33; Task review không chạy đúng 19:00 nhưng chạy bù lúc 19:39 và lỗi `ERR_CONNECTION_TIMED_OUT`. Đã thêm yêu cầu giữ Windows thức trong wrapper cho lượt sau. |
| 07:00–07:46 ngày 21/12 | Task 07:00 bị bỏ lỡ vì wrapper cũ còn chạy khi máy thức dậy; đã khởi chạy lại lúc 07:46. HEAD tới EC Points vẫn timeout sau 6 giây dù WARP báo Connected/healthy. |
| 07:54 ngày 21/12 | HEAD tới EC Points và trang login đều timeout sau 8 giây khi WARP bật và khi WARP tắt. Sau khi bật WARP lại, DNS của member HIEC trả `3.1.48.131`, TCP 443 không kết nối được. LinkedIn Learning vẫn dùng được qua WARP. |
| 10:38 ngày 21/12 | Người dùng báo HIEC có vẻ đăng nhập được, nhưng HEAD EC Points và login trên máy automation tiếp tục timeout cả với WARP bật/tắt. `npm run review` trong Chrome profile automation lỗi `net::ERR_CONNECTION_TIMED_OUT` trước màn hình đăng nhập. Cần đối chiếu profile/thiết bị mà người dùng thấy HIEC. |
| 19:00 ngày 21/12 | Task review chạy đúng giờ nhưng lại lỗi `page.goto: net::ERR_CONNECTION_TIMED_OUT` trước màn hình đăng nhập; chưa thể đọc giờ/điểm để kiểm tra đồng bộ 3 khóa LinkedIn đã Completed hôm nay. |
| 07:23 ngày 22/12 | Máy thức dậy sau khi sleep từ 20:15 ngày trước do `Application API`; Task học 07:00 bị bỏ lỡ. Sau khi thức dậy, HEAD tới EC Points vẫn timeout sau 8 giây dù WARP khỏe. Không thể đọc giờ/điểm hoặc chọn khóa HIEC. |
| 10:40 ngày 22/12 | DNS hệ thống, Cloudflare `1.1.1.1` và Google `8.8.8.8` cùng trả `3.1.48.131` cho `member.hiec.com.vn`. Qua WARP, TCP 80 và 443 tới IP này timeout trong khi `https://fpt.com.vn` phản hồi HTTP 301. Sau khi khóa LinkedIn kết thúc, tắt WARP và thử lại EC Points, login, HTTP member và trang gốc HIEC: tất cả timeout sau khoảng 4 giây; phép thử TCP 443 trực tiếp cũng thất bại. Đã bật lại WARP và kiểm tra `Connected/healthy`. Máy không bật WinHTTP hoặc user proxy. Chưa xác định lỗi ở máy, đường mạng hay máy chủ HIEC. |
| 17:34 ngày 22/12 | Sau khi hai khóa LinkedIn đã Completed, `npm run review` trong Chrome profile automation vẫn lỗi `net::ERR_CONNECTION_TIMED_OUT` tại EC Points trước màn hình đăng nhập. Tắt WARP và thử HEAD qua đường thường cũng timeout sau 5 giây; bật lại WARP và xác nhận `Connected/healthy`. Chưa đọc được giờ/điểm HIEC của ngày 22/12. |
| 19:00 ngày 22/12 | Windows Task `HIEC EC Points Review 1900` chạy đúng giờ nhưng trả mã 1; `page.goto` tiếp tục `net::ERR_CONNECTION_TIMED_OUT` tại EC Points. Không có số liệu HIEC mới để đối chiếu hai khóa LinkedIn hoàn thành ngày 22/12 hoặc các khóa đã qua 48 giờ. |
| 07:24–14:38 ngày 23/12 | Các lần HEAD EC Points qua WARP tiếp tục timeout sau khoảng 5 giây trong khi WARP `Connected/healthy` và LinkedIn Learning truy cập được. Lượt LinkedIn ngày 23/12 đã đạt 483 phút video mới và audit khóa cuối Completed, nhưng chưa thể đọc giờ/điểm HIEC để đối chiếu. |
| 20:40 ngày 24/12 | Sau khi máy thức dậy, HEAD EC Points tiếp tục timeout khoảng 5 giây qua WARP và mạng thường; WARP đã bật lại và báo `Connected/healthy`. Task review 19:00 ngày 23/12 và 24/12 bị bỏ lỡ do máy sleep, nên chưa có số giờ/điểm HIEC mới. |
| 20:45 ngày 24/12 | Task review chạy bù sau khi máy thức, phát hiện runner LinkedIn đang hoạt động nên chờ khóa profile; sau 15 phút kết thúc với `Review not completed: another run held the browser for 15 minutes`. HEAD EC Points vẫn timeout, không có số liệu mới. |
| 00:47 ngày 25/12 | HEAD EC Points tiếp tục timeout sau khoảng 5 giây dù WARP `Connected/healthy`; runner Linux vẫn hoạt động và không mở Chrome profile khác để tránh xung đột. Chưa có giờ/điểm HIEC mới. |
| 06:57 ngày 25/12 | HEAD EC Points vẫn timeout sau 5 giây qua WARP `Connected/healthy`. LinkedIn Learning đã ghi `Completed 12/25/2026` cho ba khóa được audit hôm nay và ledger đạt 485 phút video mới, nhưng chưa thể đối chiếu giờ/điểm HIEC. |
| 19:00 ngày 25/12 | Windows Task `HIEC EC Points Review 1900` chạy đúng lịch nhưng trả mã 1 lúc 19:00:27; `page.goto` lỗi `net::ERR_CONNECTION_TIMED_OUT` tại EC Points trước trang đăng nhập. Không có số giờ/điểm HIEC mới để đối chiếu các khóa LinkedIn hoàn thành từ ngày 23/12 trở về trước. |
| 19:00 ngày 26/12 | Task review trả mã 1 lúc 19:00:32 với cùng lỗi `ERR_CONNECTION_TIMED_OUT` tại EC Points. Chưa thể đọc giờ/điểm HIEC để xác nhận sai lệch đồng bộ. |
| 19:00 ngày 27/12 | Task review trả mã 1 lúc 19:00:33 với cùng lỗi `ERR_CONNECTION_TIMED_OUT`. Chưa có giờ/điểm HIEC mới để đối chiếu. |
| 19:00 ngày 28/12 | Task review trả mã 1 lúc 19:00:29 với cùng lỗi `ERR_CONNECTION_TIMED_OUT`. Chưa có giờ/điểm HIEC mới để đối chiếu. |
| 19:00 ngày 29/12 | Task review trả mã 1 lúc 19:00:45 với cùng lỗi `ERR_CONNECTION_TIMED_OUT` tại EC Points. LinkedIn ngày 29/12 đã audit 539 phút video mới và hai khóa Completed, nhưng vẫn chưa đọc được giờ/điểm HIEC thực tế. |
| 19:00 ngày 30/12 | Windows Task review không chạy (`NumberOfMissedRuns = 1`, `LastRunTime` vẫn 29/12). Máy đã sleep 11:30–18:38 do `Application API`, runner LinkedIn đang tiếp tục khóa dang dở khi thức dậy. HEAD EC Points lúc 19:03 vẫn timeout sau 5 giây; chưa có giờ/điểm HIEC mới. |
| 09:31 và 19:00 ngày 01/01 | Review chạy bù sau khi máy thức lúc 09:31 nhưng `page.goto` EC Points timeout. Lượt 19:00 trả `ERR_NAME_NOT_RESOLVED` ngay trước khi máy sleep vì pin lúc 22:26. HEAD sáng 02/01 vẫn timeout; chưa thể kết luận lỗi DNS là từ HIEC hay mạng máy test. Không có số giờ/điểm mới. |
| 19:00 ngày 02/01 | Windows Task review chạy nhưng `page.goto` EC Points trả `ERR_CONNECTION_TIMED_OUT` lúc 19:00:26; HEAD riêng cũng timeout sau 5 giây. Runner LinkedIn ghi 595 phút video mới ngày 02/01, ba khóa liên quan đã audit Viewed/Completed, nhưng không thể đối chiếu số giờ/điểm HIEC thật. |
| Sau 19:00 ngày 18/12 | Audit đọc LinkedIn Learning History cũng thất bại với `net::ERR_CONNECTION_RESET` tại `/learning/me/my-library/completed`. Điều này gợi ý đường mạng trên máy kiểm thử có thể ảnh hưởng nhiều dịch vụ; chưa xác định nguyên nhân. |

Ảnh hưởng: lượt 17/12 chỉ ghi 66/480 phút video mới trong runner trước khi mất kết nối; ngày 18/12 chưa chọn được khóa nào. Không đọc được giờ/điểm HIEC mới, nên chưa thể kết luận việc đồng bộ từng khóa sau 48 giờ. Tám khóa được chọn ngày 17/12 đã được runner xác nhận `Learning History Completed`; audit độc lập đã thử sau khi Task dừng nhưng bị lỗi kết nối LinkedIn.

## Cách tái hiện

1. Từ máy kiểm thử, mở `https://member.hiec.com.vn/ec/ec-points` trong Chrome hoặc gửi HEAD tới URL này.
2. Quan sát trang không tải hoặc nhận `ERR_CONNECTION_REFUSED` / `ERR_CONNECTION_TIMED_OUT` trước màn hình đăng nhập.
3. Chạy Windows Task review và xem lỗi `page.goto` trong `work/hiec-automation/automation.log` và `scheduler-review.log`.

Kỳ vọng: HIEC tải trang đăng nhập hoặc EC Points để chọn khóa và kiểm tra số giờ/điểm. Thực tế: không thể truy cập ổn định. Cần dev kiểm tra khả năng phục vụ HTTPS và đường mạng tới `member.hiec.com.vn`; báo cáo không khẳng định nguyên nhân gốc. Chưa gửi vì chưa xác định kênh dev trong dự án.
