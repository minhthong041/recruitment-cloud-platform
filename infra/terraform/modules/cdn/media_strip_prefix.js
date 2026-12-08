// CloudFront Function (cloudfront-js-2.0), gắn vào behavior /media/* ở sự kiện viewer-request.
// Key trong bucket ảnh là avatars/<sub>/..., logos/<sub>/... (không có tiền tố media/), nên bỏ "/media"
// trước khi gửi sang S3: /media/avatars/a/b.png -> /avatars/a/b.png.
function handler(event) {
  var request = event.request;
  var prefix = "/media";

  if (request.uri.indexOf(prefix + "/") === 0) {
    request.uri = request.uri.substring(prefix.length);
  }
  return request;
}
