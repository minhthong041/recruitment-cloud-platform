from django.urls import path

from . import views

urlpatterns = [
    path("health", views.health, name="health"),
    path("me", views.MeView.as_view(), name="me"),
    path("me/candidate-profile", views.CandidateProfileView.as_view(), name="me-candidate-profile"),
    path("me/skills", views.SkillsView.as_view(), name="me-skills"),
    path("me/experiences", views.ExperienceListView.as_view(), name="me-experiences"),
    path(
        "me/experiences/<int:pk>",
        views.ExperienceDetailView.as_view(),
        name="me-experience-detail",
    ),
    path("me/addresses", views.AddressListView.as_view(), name="me-addresses"),
    path("me/addresses/<int:pk>", views.AddressDetailView.as_view(), name="me-address-detail"),
]
