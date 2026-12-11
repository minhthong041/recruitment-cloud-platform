// Chính sách mật khẩu của User Pool (infra/terraform/modules/auth): ≥ 8 ký tự, chữ thường, chữ hoa, số.
export const PASSWORD_RE = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d).{8,}$/;
export const PASSWORD_RULE = "Tối thiểu 8 ký tự, có chữ thường, chữ hoa và số.";
export const PASSWORD_WEAK = "Mật khẩu chưa đủ mạnh: tối thiểu 8 ký tự, có chữ thường, chữ hoa và số.";
