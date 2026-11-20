from django.contrib import admin
from django.urls import include, path

urlpatterns = [
    path("api/users/admin/", admin.site.urls),
    path("api/users/", include("users.urls")),
]
