import pytest
from django.contrib.auth.models import User
from rest_framework.test import APIClient
from swiftpay.merchants.models import Merchant


@pytest.fixture
def api_client():
    return APIClient()


@pytest.fixture
def registered_merchant(db):
    user = User.objects.create_user(
        username='login@example.com',
        email='login@example.com',
        password='StrongPassword123!',
        first_name='Login Merchant',
    )
    merchant = Merchant.objects.create(user=user, name='Login Merchant')
    return user, merchant


@pytest.mark.django_db
def test_login_with_email(api_client, registered_merchant):
    _, merchant = registered_merchant
    response = api_client.post(
        '/api/v1/auth/login/',
        data={'email': 'login@example.com', 'password': 'StrongPassword123!'},
        format='json',
    )
    assert response.status_code == 200
    assert 'access' in response.data
    assert 'refresh' in response.data
    assert response.data['merchant_id'] == str(merchant.id)
    assert response.data['merchant_name'] == 'Login Merchant'


@pytest.mark.django_db
def test_login_with_username_still_works(api_client, registered_merchant):
    response = api_client.post(
        '/api/v1/auth/login/',
        data={'username': 'login@example.com', 'password': 'StrongPassword123!'},
        format='json',
    )
    assert response.status_code == 200
    assert 'access' in response.data


@pytest.mark.django_db
def test_login_wrong_password_returns_401(api_client, registered_merchant):
    response = api_client.post(
        '/api/v1/auth/login/',
        data={'email': 'login@example.com', 'password': 'WrongPassword!'},
        format='json',
    )
    assert response.status_code == 401


@pytest.mark.django_db
def test_login_missing_credentials_returns_400(api_client):
    response = api_client.post(
        '/api/v1/auth/login/',
        data={'password': 'StrongPassword123!'},
        format='json',
    )
    assert response.status_code == 400
