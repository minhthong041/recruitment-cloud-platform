# Load test

Mục tiêu: thấy ECS Auto Scaling tự thêm task khi có tải và bớt task khi hết tải, kèm số liệu p95 và tỉ lệ lỗi cho báo cáo.

| API | Kịch bản | Trạng thái |
|---|---|---|
| `GET /api/jobs` (công khai, chỉ đọc) | [`load-test/search-jobs.js`](../load-test/search-jobs.js) | Đã chạy trên AWS ngày 11/12/2026, xem [Kết quả](#kết-quả) |
| `POST /api/applications` (cần token, ghi dữ liệu) | [`load-test/submit-applications.js`](../load-test/submit-applications.js) | Đã chạy trên AWS ngày 12/12/2026, xem [Kết quả nộp hồ sơ](#kết-quả-nộp-hồ-sơ) |

## Kịch bản tìm kiếm

Số request mỗi giây tăng dần tới đỉnh, giữ một lúc rồi dừng. Mỗi request chọn ngẫu nhiên một kiểu: danh sách mới nhất, từ khóa,
bộ lọc, từ khóa kèm bộ lọc. k6 in p95 riêng cho từng kiểu.

| Biến | Mặc định | Ý nghĩa |
|---|---|---|
| `BASE_URL` | `http://localhost:8002` | Địa chỉ web (CloudFront) hoặc job-service ở local |
| `PEAK_RPS` | `30` | Số request mỗi giây lúc cao nhất |
| `RAMP` | `2m` | Thời gian tăng từ 1 lên đỉnh |
| `HOLD` | `10m` | Thời gian giữ đỉnh |

Giá trị mặc định **không hợp để đo trên AWS khi chỉ có 1 task**: tải tăng quá nhanh nên phần lớn request lỗi, như ở
[lần 1](#vì-sao-lần-1-không-tự-phục-hồi). Trên AWS dùng `RAMP=20m HOLD=4m`, xem [Chạy trên AWS](#chạy-trên-aws).

Giữ đỉnh 10 phút vì Auto Scaling cần CPU trên 60% trong khoảng 3 phút mới thêm task, rồi task mới mất thêm 1 đến 2 phút để nhận
request. Trước khi bắn tải, kịch bản gọi thử từng truy vấn và dừng nếu có truy vấn lỗi hoặc không ra tin nào.

k6 báo không đạt khi p95 từ 2 giây, lỗi từ 1%, hoặc có request bị API Gateway chặn (429).

Cài [k6](https://grafana.com/docs/k6/latest/set-up/install-k6/) trên Windows:

```powershell
winget install --id GrafanaLabs.k6 --source winget
```

Thử kịch bản ở local (job-service đang chạy ở cổng 8002 và đã nạp `seed_demo_jobs`):

```powershell
k6 run -e PEAK_RPS=3 -e RAMP=5s -e HOLD=10s load-test/search-jobs.js
```

## Chạy trên AWS

Báo cả nhóm trước: web có thể chậm và alarm có thể gửi email trong lúc chạy.

1. **Chuẩn bị:** RDS đang chạy và đã nạp dữ liệu mẫu (`seed_demo_jobs`, xem [README](../README.md#dữ-liệu-mẫu-cho-demo-và-load-test)).

2. **Bật service và nâng tạm giới hạn API Gateway.** Mặc định là 20 request/giây; không nâng thì phần lớn request nhận 429 và
   CPU không đủ cao để thêm task. Chạy trong `infra/terraform`:

   ```powershell
   terraform apply "-var=services_enabled=true" "-var=api_rate_limit=100"
   ```

3. **Chạy thử ngắn** để chắc không có lỗi, ở thư mục gốc của repo:

   ```powershell
   $web = "https://<domain CloudFront>"
   k6 run -e BASE_URL=$web -e PEAK_RPS=5 -e RAMP=15s -e HOLD=30s load-test/search-jobs.js
   ```

4. **Chạy thật** (khoảng 25 phút), giữ dashboard mở. Nên tăng tải từ từ: với mặc định `RAMP=2m`, 1 task quá tải
   trước khi Auto Scaling kịp phản ứng và phần lớn request lỗi (xem [lần 1](#vì-sao-lần-1-không-tự-phục-hồi)).

   ```powershell
   k6 run -e BASE_URL=$web -e PEAK_RPS=25 -e RAMP=20m -e HOLD=4m load-test/search-jobs.js
   ```

5. **Chờ khoảng 20 phút** sau khi hết tải để thấy số task giảm, rồi lấy lịch sử tăng giảm và chụp dashboard:

   ```powershell
   aws application-autoscaling describe-scaling-activities --service-namespace ecs --resource-id service/recruitment-cluster/job-service --query "ScalingActivities[:10].[StartTime,Description,Cause]" --output table
   ```

6. **Dọn lại:** tắt service và trả giới hạn về 20 request/giây. Không dùng RDS nữa thì stop.

   ```powershell
   # Không truyền lại api_rate_limit: giới hạn tự về mặc định 20 request/giây.
   terraform apply "-var=services_enabled=false"
   ```

## Kết quả

Chạy tối 11/12/2026 từ một máy cá nhân, qua CloudFront, với 52 tin mẫu. Giới hạn API Gateway nâng tạm lên 100 request/giây.
Job Service chạy task 0,25 vCPU, tối thiểu 1 và tối đa 3 task.

| Lần | API | Cách tăng tải | Số task (trước → cao nhất → sau) | Request hoàn thành | p50 | p95 | Tỉ lệ lỗi |
|---|---|---|---|---:|---:|---:|---:|
| 1 (22:08–22:20) | `GET /api/jobs` | 1 → 30 request/giây trong 2 phút, giữ 10 phút | 1 → 3 → 1 | 15.096 | 15,06 s | 15,12 s | 75,4% |
| 2 (22:43–23:01) | `GET /api/jobs` | 1 → khoảng 23 request/giây trong 18,5 phút | 1 → 3 → tắt service | 13.701 | 0,08 s | 15,06 s | 7,1% |

Cả hai lần đều không đạt ngưỡng của kịch bản (p95 dưới 2 giây, lỗi dưới 1%), vì có lúc tải vượt sức của các task đang chạy.
Không có request nào bị 429. Chi phí của đợt test: **chưa có**, điền khi Cost Explorer có số liệu ngày 11/12.

![CloudWatch Dashboard trong lúc chạy hai lần load test](load-test/2026-12-11-dashboard.png)

Số task trên dashboard có lúc lên 5, nhiều khả năng do task cũ và task thay thế cùng chạy một lúc. Auto Scaling không đặt quá 3.

### Nhận xét

- **Một task chịu khoảng 8 request/giây.** Tới 7,4 request/giây p95 vẫn dưới 0,5 giây; ở 8 request/giây CPU chạm 100% và request
  bắt đầu chờ tới 15 giây rồi lỗi 504.
- **Mốc 15 giây nhiều khả năng là timeout của ECS Service Connect.** Proxy của Service Connect chạy cạnh container và mặc định
  [cắt request sau 15 giây](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/service-connect-concepts-deploy.html);
  Terraform chưa đổi giá trị này. API Gateway chờ tới 29 giây, ALB chờ tới 60 giây, và ở lần 1 ALB ghi nhận mọi lỗi 5xx đều do
  phía task trả về. Chưa có log của proxy để xác nhận trực tiếp.
- **3 task chịu được 22,6 request/giây**, p95 khoảng 0,2 giây, không lỗi. Bốn kiểu tìm kiếm có p95 gần nhau (163–214 ms).
- **Auto Scaling cần khoảng 5 phút mới phản ứng.** Ở lần 2, CPU vượt 60% từ 22:47 nhưng 22:52:44 mới có yêu cầu thêm task.
- **Hết tải thì số task giảm về 1 sau khoảng 21 phút:** lần 1 dừng lúc 22:20:55, còn 2 task lúc 22:38:54 và 1 task lúc 22:41:53.
  Đây là cách hoạt động bình thường: Auto Scaling chỉ bớt task khi CPU dưới 54% trong 15 phút liên tiếp, và sau mỗi lần bớt phải
  chờ ít nhất 2 phút (`scale_in_cooldown = 120`).
- **Nghẽn ở job-service, không phải database.** CPU của RDS cao nhất 37%.
- **Alarm hoạt động:** ở lần 1, alarm lỗi 5xx bật sau khoảng 3 phút và alarm độ trễ p95 bật sau khoảng 7 phút.

### Lần 2 theo từng giai đoạn

| Thời gian | Tải (request/giây) | p95 mỗi phút | CPU | Request lỗi | Số task |
|---|---:|---:|---:|---:|---|
| 22:43–22:48 | 1,2–7,4 | 0,13–0,45 s | 8–83% | 0 | 1 |
| 22:49–22:52 | 8,0–13,2 | 3,7–15,1 s | 75–100% | 926 | 1, lên 2 ở cuối |
| 22:53–22:54 | 13,8–15,4 | 15,0 rồi 5,6 s | 51–77% | 48 | 2 |
| 22:55–23:01 | 15,8–22,6 | 0,15–0,26 s | 40–61% | 0 | 3 |

![Tải, độ trễ, CPU và số task ở lần 2](load-test/2026-12-11-run2.png)

### Vì sao lần 1 không tự phục hồi

Tải tăng nhanh hơn tốc độ thêm task. Task quá tải không kịp trả lời health check của ALB trong 5 giây nên bị coi là hỏng, ECS
dừng nó và tạo task mới. Số task đang phục vụ vì vậy giảm đi đúng lúc cần nhiều nhất. Log của ECS ghi ít nhất 4 task bị thay như vậy.

Hướng cải thiện, chưa làm:

- Tăng số task tối thiểu trước giờ cao điểm hoặc trước buổi demo.
- Nới health check để task quá tải tạm thời không bị thay.
- Thêm task theo số request trên mỗi task, phản ứng sớm hơn so với theo CPU.

### Giới hạn của số liệu

- Mỗi kịch bản chỉ chạy một lần. Lần 2 dự kiến lên 25 request/giây rồi giữ 4 phút, nhưng bị ngắt ở phút 18,5.
- Ở lần 1, k6 dùng hết 300 người dùng ảo nên bỏ 5.213 lượt gửi; tải thật tới hệ thống thấp hơn 30 request/giây.
- 52 tin là ít, chưa cho biết tốc độ tìm kiếm khi có nhiều dữ liệu.

## Phần nộp hồ sơ

Kịch bản nộp 50 hồ sơ, 1 request/giây, để đo p95 và tỉ lệ lỗi của `POST /api/applications`. Quy mô này **không đủ để
application-service tăng task**; phần tăng và giảm task đã đo ở API tìm kiếm.

| Biến | Mặc định | Ý nghĩa |
|---|---|---|
| `BASE_URL` | (bắt buộc) | Địa chỉ web (CloudFront) |
| `ID_TOKEN` | (bắt buộc) | ID token của một ứng viên, đặt bằng biến môi trường để không hiện trên dòng lệnh |
| `COUNT` | `50` | Số hồ sơ cần nộp, tối đa bằng số tin mẫu ứng viên đó chưa nộp (52 tin) |
| `RPS` | `1` | Số request mỗi giây |

Kịch bản tự upload một CV mẫu rồi dùng chung cho mọi hồ sơ. Nó **chỉ nộp vào tin của nhà tuyển dụng mẫu**: email của họ
là địa chỉ `example.vn` không có thật, SES đang ở sandbox nên từ chối gửi tới đó. Không chạy kịch bản này sau khi SES ra khỏi sandbox.

Không chạy được ở local vì bản local không có S3.

### Kết quả nộp hồ sơ

Chạy rạng sáng 12/12/2026 từ một máy cá nhân, qua CloudFront, bằng một tài khoản ứng viên test. Application Service chạy
1 task, giới hạn API Gateway giữ mặc định 20 request/giây.

| Lần | Số hồ sơ | Tốc độ | Trả 201 / đã lưu | p50 | p95 | Lớn nhất | Tỉ lệ lỗi | 429 |
|---|---:|---|---:|---:|---:|---:|---:|---:|
| Chạy thử | 1 | 1 request/giây | 1 / 1 | 1,25 s | 1,25 s | 1,25 s | 0% | 0 |
| Chạy thật | 50 | 1 request/giây | 50 / 50 | 303 ms | 431 ms | 454 ms | 0% | 0 |

Số liệu lấy ở dòng `{ name:submit }`. Cả hai lần đều đạt ngưỡng của kịch bản (p95 dưới 2 giây, lỗi dưới 1%, không có 429).
Lần chạy thử chậm hơn vì là request nộp đầu tiên sau khi service vừa bật. Sau khi chạy, hàng đợi
`recruitment-application-events` và DLQ đều còn 0 message: Lambda đã xử lý hết 51 sự kiện.

Ở 1 request/giây, CPU không đủ cao để Auto Scaling thêm task, nên kết quả chỉ cho biết luồng ghi chạy ổn ở tải thấp, chưa
cho biết năng lực tối đa của API nộp hồ sơ.

### Cách chạy

1. **Chuẩn bị:** RDS đang chạy và đã nạp `seed_demo_jobs` trong vòng 60 ngày (xem [README](../README.md#dữ-liệu-mẫu-cho-demo-và-load-test);
   tin mẫu có hạn nộp 60 ngày, quá hạn sẽ bị lọc khỏi `GET /api/jobs` và kịch bản báo "Chỉ còn 0 tin"). Bật service trong
   `infra/terraform`, không cần nâng `api_rate_limit`:

   ```powershell
   terraform apply "-var=services_enabled=true"
   ```

2. Đăng nhập trên web bằng một **tài khoản ứng viên dành riêng cho test**, đã tạo hồ sơ ứng viên. Chạy thử `COUNT=1` rồi
   chạy thật 50 hồ sơ sẽ dùng 51/52 tin mẫu, nên **mỗi tài khoản test chỉ chạy đủ một lần**; nếu lần chạy hỏng giữa chừng
   hoặc muốn chạy lại thì cần tạo tài khoản ứng viên mới (hoặc giảm `COUNT`).

3. Lấy ID token: mở DevTools (F12), thẻ Console, chạy lệnh sau để chép token vào clipboard:

   ```js
   const k = Object.keys(localStorage).find((x) => x.endsWith(".LastAuthUser")); copy(localStorage[k.replace("LastAuthUser", localStorage[k] + ".idToken")])
   ```

   Lệnh lấy token của tài khoản đang đăng nhập (trình duyệt có thể còn token cũ của tài khoản khác). Token dùng được
   15 phút (lần chạy dài hơn 15 phút phải chia nhỏ và lấy token mới) và có quyền như đang đăng nhập: không gửi cho ai,
   không lưu vào file.

4. Chạy thử một hồ sơ, rồi chạy thật, ở thư mục gốc của repo:

   ```powershell
   $env:ID_TOKEN = Read-Host "Dan token"   # dán token rồi Enter; đừng dùng Get-Clipboard nếu vừa chép lệnh này
   $web = "https://<domain CloudFront>"
   k6 run -e BASE_URL=$web -e COUNT=1 load-test/submit-applications.js
   k6 run -e BASE_URL=$web load-test/submit-applications.js
   Remove-Item Env:ID_TOKEN
   ```

   Lấy số liệu ở các dòng `{ name:submit }`; các dòng còn lại tính cả request chuẩn bị. Dòng "Số hồ sơ đã lưu thêm" phải
   bằng số request trả 201.

5. Tắt service:

   ```powershell
   terraform apply "-var=services_enabled=false"
   ```

**Dữ liệu để lại sau khi chạy:** khoảng 51 hồ sơ *"Hồ sơ tạo bởi load test."* sẽ nằm trong mục việc đã nộp của tài khoản
test, dashboard của 7 nhà tuyển dụng mẫu và bảng `notifications` trong DynamoDB. Nhóm chấp nhận để lại vì 7 nhà tuyển dụng
mẫu không có tài khoản đăng nhập để demo; nếu cần giữ database sạch tuyệt đối cho buổi demo thì chạy sau khi bảo vệ (hoặc
xóa các bản ghi của tài khoản test trong bảng `applications`).
