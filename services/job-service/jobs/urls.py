from django.urls import path

from . import views

# `/api/jobs` (không có dấu `/` cuối) khai báo ở config/urls.py.
urlpatterns = [
    path("health", views.health, name="health"),
    path(
        "internal/open-with-skills", views.InternalOpenJobsView.as_view(), name="internal-open-jobs"
    ),
    path("admin", views.AdminJobListView.as_view(), name="admin-jobs"),
    path("stats", views.JobStatsView.as_view(), name="job-stats"),
    path("mine", views.MyJobListView.as_view(), name="my-jobs"),
    path("mine/<uuid:id>", views.MyJobDetailView.as_view(), name="my-job-detail"),
    path("skills", views.SkillListView.as_view(), name="skills"),
    path("provinces", views.ProvinceListView.as_view(), name="provinces"),
    path("currencies", views.CurrencyListView.as_view(), name="currencies"),
    path("work-models", views.WorkModelListView.as_view(), name="work-models"),
    path("<uuid:id>/approve", views.JobReviewView.as_view(approve=True), name="job-approve"),
    path("<uuid:id>/reject", views.JobReviewView.as_view(), name="job-reject"),
    path("<uuid:id>/remove", views.JobRemoveView.as_view(), name="job-remove"),
    path("<uuid:id>", views.JobDetailView.as_view(), name="job-detail"),
]
