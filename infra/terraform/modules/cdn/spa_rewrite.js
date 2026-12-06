// CloudFront Function (cloudfront-js-2.0), gắn vào behavior mặc định ở sự kiện viewer-request.
// React Router xử lý đường dẫn ở trình duyệt, còn S3 chỉ có index.html và các file trong assets/.
// Đường dẫn không có phần mở rộng (ví dụ /jobs/123) được đổi thành /index.html để F5 hay mở link trực tiếp vẫn ra app.
// Không dùng custom_error_response 403/404 vì nó áp cho cả /api/*, biến lỗi JSON của API thành trang HTML.
function handler(event) {
  var request = event.request;
  var uri = request.uri;
  var lastSegment = uri.substring(uri.lastIndexOf("/") + 1);

  if (uri !== "/" && lastSegment.indexOf(".") === -1) {
    request.uri = "/index.html";
  }
  return request;
}
