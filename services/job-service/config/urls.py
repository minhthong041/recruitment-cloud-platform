from django.urls import include, path

from jobs.views import JobListCreateView

urlpatterns = [
    # Spec dùng `/api/jobs` không có dấu `/` cuối (danh sách và đăng tin).
    path("api/jobs", JobListCreateView.as_view(), name="jobs"),
    path("api/jobs/", include("jobs.urls")),
]
