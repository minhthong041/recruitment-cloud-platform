# OpenAPI

Hợp đồng API (contract-first) của từng service, viết **trước** khi code.

- Mỗi service một file: `user-service.yaml`, `job-service.yaml`, `application-service.yaml`, `recommendation-service.yaml`, `notification-service.yaml`.
- Đường dẫn bắt đầu bằng tiền tố của service, ví dụ `/api/jobs/...`.
- FastAPI tự sinh spec tại `/api/<service>/openapi.json`; có thể dùng để đối chiếu.
- Sửa API thì cập nhật file ở đây trong cùng PR.
