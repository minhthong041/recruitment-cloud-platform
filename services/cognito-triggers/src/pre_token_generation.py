"""Pre Token Generation (V1): thêm claim `groups` vào ID token.

API Gateway HTTP API không đọc được claim có dấu hai chấm (`cognito:groups`) trong parameter
mapping, nên chép danh sách group sang claim `groups` để map vào header x-user-groups (modules/api).

- Giá trị là chuỗi các group nối bằng dấu phẩy, ví dụ "candidate" hoặc "candidate,employer":
  V1 chỉ cho claim kiểu chuỗi. Service tách chuỗi theo dấu phẩy.
- Không có group (tài khoản tạo trước khi có trigger, hoặc Post-Confirmation lỗi) vẫn thêm claim với
  giá trị "none": AWS không ghi rõ API Gateway làm gì khi claim thiếu, nên luôn có giá trị để header
  client tự gửi chắc chắn bị ghi đè. "none" không phải vai trò nào nên service trả 403.
- User Pool gói Lite chỉ hỗ trợ trigger V1 (sửa được ID token, không sửa access token);
  frontend gửi ID token nên đủ dùng.
"""

GROUPS_CLAIM = "groups"
NO_GROUP = "none"


def handler(event, context):
    group_config = event.get("request", {}).get("groupConfiguration") or {}
    groups = group_config.get("groupsToOverride") or []
    value = ",".join(sorted(groups)) or NO_GROUP
    event.setdefault("response", {})["claimsOverrideDetails"] = {
        "claimsToAddOrOverride": {GROUPS_CLAIM: value},
    }
    return event
