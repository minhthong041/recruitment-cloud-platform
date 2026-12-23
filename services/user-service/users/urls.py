from django.urls import path

from . import views

urlpatterns = [
    path("health", views.health, name="health"),
    path("accounts", views.AccountListView.as_view(), name="user-accounts"),
    path("stats", views.UserStatsView.as_view(), name="user-stats"),
    path("<uuid:user_id>/lock", views.AccountStatusView.as_view(active=False), name="user-lock"),
    path("<uuid:user_id>/unlock", views.AccountStatusView.as_view(active=True), name="user-unlock"),
    path("me", views.MeView.as_view(), name="me"),
    path("me/candidate-profile", views.CandidateProfileView.as_view(), name="me-candidate-profile"),
    path("me/company-profile", views.CompanyProfileView.as_view(), name="me-company-profile"),
    path("me/skills", views.SkillsView.as_view(), name="me-skills"),
    path("me/experiences", views.ExperienceListView.as_view(), name="me-experiences"),
    path(
        "me/experiences/<int:pk>",
        views.ExperienceDetailView.as_view(),
        name="me-experience-detail",
    ),
    path("me/addresses", views.AddressListView.as_view(), name="me-addresses"),
    path("me/addresses/<int:pk>", views.AddressDetailView.as_view(), name="me-address-detail"),
    path(
        "<uuid:user_id>/company-profile",
        views.PublicCompanyProfileView.as_view(),
        name="company-profile",
    ),
    path(
        "<uuid:user_id>/candidate-profile",
        views.CandidateProfileDetailView.as_view(),
        name="candidate-profile",
    ),
    path("internal/<uuid:user_id>", views.InternalUserView.as_view(), name="internal-user"),
    path(
        "internal/<uuid:user_id>/skills",
        views.InternalUserSkillsView.as_view(),
        name="internal-user-skills",
    ),
    path("provinces", views.ProvinceListView.as_view(), name="provinces"),
    path("provinces/<str:code>/wards", views.WardListView.as_view(), name="province-wards"),
]
