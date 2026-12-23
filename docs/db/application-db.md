# Schema: application_db
Database: pgsql
Tables: 3
Columns are NOT NULL unless marked nullable.

## applications
id: uuid PK
job_title: varchar(255)
employer_id: uuid
job_id: uuid
candidate_id: uuid
cv_key: varchar(255)
cover_letter: text nullable
status: enum
applied_at: timestamptz
updated_at: timestamptz nullable
candidate_email: varchar(100)
candidate_name: varchar(255)

## application_status_histories -- Lịch sử đổi trạng thái hồ sơ
id: uuid PK
application_id: uuid FK
old_status: enum nullable
new_status: enum
changed_by: uuid
note: text nullable
changed_at: timestamptz

## interviews -- Lịch phỏng vấn của hồ sơ
id: uuid PK
application_id: uuid FK
scheduled_at: timestamptz
duration_minutes: integer
mode: enum
location: varchar(500)
note: text nullable
status: enum
candidate_note: text nullable
created_at: timestamptz
updated_at: timestamptz nullable

## Relationships
applications.id → application_status_histories.application_id (one-to-many)
applications.id → interviews.application_id (one-to-many, ON DELETE CASCADE)

## Groups
application_db: applications, application_status_histories, interviews

## Enums
applications.status: Pending, Reviewed, Interviewing, Approved, Rejected
application_status_histories.old_status: Pending, Reviewed, Interviewing, Approved, Rejected
application_status_histories.new_status: Pending, Reviewed, Interviewing, Approved, Rejected
interviews.mode: Online, Onsite
interviews.status: Proposed, Confirmed, Declined, Cancelled

## Indexes
applications.82a7cebe-a651-4f48-8588-23b76372036c (unique): job_id, candidate_id
applications.7493a451-fad5-4c7f-b5ba-5c73b7399a36 (index): employer_id, status
applications.e3d66834-98ce-4b3f-b780-db768470be9b (index): candidate_id, applied_at
application_status_histories.a96df204-bf06-413c-ba3f-bf9ff63fe0aa (index): application_id, changed_at
interviews.ix_interviews_application_id (index): application_id
interviews.uq_interviews_application_active (unique, partial WHERE status <> 'Cancelled'): application_id
interviews.ck_interviews_duration_minutes (check): duration_minutes BETWEEN 15 AND 480

## Notes
"candidate_email, candidate_name lấy từ User Service (GET /api/users/internal/{id}) lúc nộp hồ sơ (users.email là nguồn chung cho mọi service); candidate_email dùng làm recipient_email trong sự kiện SQS. job_id, candidate_id, employer_id là tham chiếu logic (không FK). Unique (job_id, candidate_id): ứng viên bị Rejected không nộp lại được job đó. Mỗi hồ sơ chỉ có một lịch chưa hủy (partial unique index); lịch Cancelled giữ lại làm lịch sử. Đổi lịch (PATCH) đưa status về Proposed. scheduled_at lưu UTC, frontend hiển thị giờ VN."
