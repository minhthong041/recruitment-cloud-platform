from django.contrib import admin
from django.urls import include, path

urlpatterns = [
    path("api/jobs/admin/", admin.site.urls),
    path("api/jobs/", include("jobs.urls")),
]
