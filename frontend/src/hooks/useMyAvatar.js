import { notifications } from "@mantine/notifications";
import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router";
import { apiGet, apiPut } from "../api/client.js";
import { mediaUrl, UPLOAD_RULES, uploadFile } from "../api/uploads.js";
import { useAuth } from "../auth/AuthProvider.jsx";
import { ROLES } from "../auth/mode.js";

/** Trang hồ sơ phát sự kiện này sau khi lưu (detail = hồ sơ đã lưu) để header cập nhật ảnh. */
export const PROFILE_SAVED_EVENT = "rcp:profile-saved";

export function notifyProfileSaved(profile) {
  window.dispatchEvent(new CustomEvent(PROFILE_SAVED_EVENT, { detail: profile }));
}

/** Đổi ảnh từ menu avatar phát sự kiện này (detail = { key, preview, file }) để form hồ sơ đang mở nhận key mới. */
export const AVATAR_CHANGED_EVENT = "rcp:avatar-changed";

/**
 * Form hồ sơ gọi hook này để nhận key ảnh vừa đổi từ menu logo. Nếu không, lần "Lưu" sau của form
 * gửi lại key cũ và ghi đè ảnh mới. Chỉ cập nhật key ảnh, không đụng các ô đang sửa dở.
 */
export function useAvatarChanged(handler) {
  const handlerRef = useRef(handler);
  handlerRef.current = handler;
  useEffect(() => {
    const listener = (event) => handlerRef.current(event.detail);
    window.addEventListener(AVATAR_CHANGED_EVENT, listener);
    return () => window.removeEventListener(AVATAR_CHANGED_EVENT, listener);
  }, []);
}

/**
 * Ảnh đại diện theo vai trò: ứng viên là `avatar_key` của hồ sơ, nhà tuyển dụng là `logo_key` của công ty.
 * PUT hồ sơ ghi đè toàn bộ (docs/openapi/user-service.yaml) nên gửi lại mọi trường cũ, chỉ đổi key ảnh.
 */
const SOURCES = {
  [ROLES.CANDIDATE]: {
    path: "/api/users/me/candidate-profile",
    setupPath: "/candidate/profile",
    purpose: "avatar",
    keyField: "avatar_key",
    toPayload: (p, key) => ({
      full_name: p.full_name,
      phone_number: p.phone_number ?? null,
      experience_years: p.experience_years ?? null,
      bio: p.bio ?? null,
      avatar_key: key,
    }),
  },
  [ROLES.EMPLOYER]: {
    path: "/api/users/me/company-profile",
    setupPath: "/employer/company",
    purpose: "logo",
    keyField: "logo_key",
    toPayload: (p, key) => ({
      company_name: p.company_name,
      description: p.description ?? null,
      website: p.website ?? null,
      logo_key: key,
    }),
  },
};

/** { src, accept, uploading, changeAvatar(file) }; `src` null khi chưa có ảnh (Avatar hiện chữ cái đầu). */
export function useMyAvatar() {
  const { isAuthenticated, role } = useAuth();
  const navigate = useNavigate();
  const source = isAuthenticated ? SOURCES[role] : undefined;
  const [profile, setProfile] = useState(null);
  const [preview, setPreview] = useState(null);
  const [uploading, setUploading] = useState(false);

  useEffect(() => {
    setProfile(null);
    setPreview(null);
    if (!source) return undefined;
    const controller = new AbortController();
    // Chưa có hồ sơ (404) hay lỗi mạng: bỏ qua, avatar hiện chữ cái đầu.
    apiGet(source.path, { signal: controller.signal })
      .then(setProfile)
      .catch(() => {});
    const onSaved = (event) => {
      setProfile(event.detail);
      setPreview(null);
    };
    window.addEventListener(PROFILE_SAVED_EVENT, onSaved);
    return () => {
      controller.abort();
      window.removeEventListener(PROFILE_SAVED_EVENT, onSaved);
    };
  }, [source]);

  // Giải phóng URL xem trước (blob:) khi đổi ảnh khác hoặc rời trang.
  useEffect(() => {
    if (!preview?.startsWith("blob:")) return undefined;
    return () => URL.revokeObjectURL(preview);
  }, [preview]);

  async function changeAvatar(file) {
    if (!source || !file) return;
    setUploading(true);
    try {
      // Đọc lại hồ sơ ngay trước khi ghi để không đè thay đổi vừa lưu ở tab khác.
      const current = await apiGet(source.path).catch((error) => {
        if (error.status === 404) return null;
        throw error;
      });
      if (!current) {
        notifications.show({ color: "yellow", message: "Hãy lưu hồ sơ trước khi đặt ảnh đại diện." });
        navigate(source.setupPath);
        return;
      }
      const { key, publicUrl } = await uploadFile(source.purpose, file);
      const saved = await apiPut(source.path, source.toPayload(current, key));
      setProfile(saved);
      // Chưa cấu hình CloudFront (chạy local): xem bằng file trên máy.
      const nextPreview = mediaUrl(key) ? null : (publicUrl ?? URL.createObjectURL(file));
      setPreview(nextPreview);
      window.dispatchEvent(new CustomEvent(AVATAR_CHANGED_EVENT, { detail: { key: saved[source.keyField], preview: nextPreview, file } }));
      notifications.show({ color: "green", message: "Đã đổi ảnh đại diện." });
    } catch (error) {
      notifications.show({ color: "red", message: error.message });
    } finally {
      setUploading(false);
    }
  }

  return {
    src: preview ?? mediaUrl(profile?.[source?.keyField]),
    accept: source ? UPLOAD_RULES[source.purpose].accept.join(",") : "",
    uploading,
    changeAvatar,
  };
}
