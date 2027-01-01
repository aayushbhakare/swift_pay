from decimal import Decimal
import pytest
from django.contrib.auth.models import User
from rest_framework.test import APIClient
from swiftpay.merchants.models import Merchant, MerchantBalance
from swiftpay.merchants.views import _issue_key_pair
from swiftpay.payments.models import Payment, PaymentStatus
from swiftpay.webhooks.models import WebhookOutbox


@pytest.fixture
def api_client():
    return APIClient()


@pytest.fixture
def merchant_with_api_key(db):
    user = User.objects.create_user(username='api_merchant@example.com', email='api_merchant@example.com', password='Password123!')
    merchant = Merchant.objects.create(
        user=user,
        name='API Test Merchant',
        pan='ABCDE1234F',
        bank_name='HDFC Bank',
        account_number='123456789012',
        ifsc_code='HDFC0001234',
        webhook_url='https://example.com/webhooks/default',
    )
    MerchantBalance.objects.create(merchant=merchant)
    key_id, key_secret = _issue_key_pair(merchant)
    return merchant, key_id, key_secret


@pytest.mark.django_db
def test_create_payment_with_x_merchant_key_secret(api_client, merchant_with_api_key):
    merchant, _, key_secret = merchant_with_api_key
    response = api_client.post(
        '/api/v1/payments/',
        data={'amount': '45000.00', 'currency': 'INR'},
        format='json',
        HTTP_X_MERCHANT_KEY=key_secret,
        HTTP_IDEMPOTENCY_KEY='order_88412',
    )
    assert response.status_code == 201
    assert response.data['amount'] == '45000.00'
    assert response.data['currency'] == 'INR'
    assert response.data['status'] == PaymentStatus.INITIATED
    assert response.data['idempotency_key'] == 'order_88412'

    balance = MerchantBalance.objects.get(merchant=merchant)
    assert balance.pending_balance == Decimal('45000.00')
    outbox = WebhookOutbox.objects.get(merchant=merchant)
    assert outbox.target_url == 'https://example.com/webhooks/default'


@pytest.mark.django_db
def test_create_payment_with_key_id_and_secret_pair(api_client, merchant_with_api_key):
    merchant, key_id, key_secret = merchant_with_api_key
    response = api_client.post(
        '/api/v1/payments/',
        data={'amount': '125.50', 'currency': 'INR', 'webhook_url': 'https://example.com/custom-hook'},
        format='json',
        HTTP_X_MERCHANT_KEY=f'{key_id}:{key_secret}',
    )
    assert response.status_code == 201
    payment = Payment.objects.get(id=response.data['id'])
    assert payment.webhook_url == 'https://example.com/custom-hook'
    outbox = WebhookOutbox.objects.get(merchant=merchant)
    assert outbox.target_url == 'https://example.com/custom-hook'


@pytest.mark.django_db
def test_create_payment_idempotency_avoids_duplicate_charge(api_client, merchant_with_api_key):
    merchant, _, key_secret = merchant_with_api_key
    first = api_client.post(
        '/api/v1/payments/',
        data={'amount': '500.00', 'currency': 'INR'},
        format='json',
        HTTP_X_MERCHANT_KEY=key_secret,
        HTTP_IDEMPOTENCY_KEY='dup_order_1',
    )
    second = api_client.post(
        '/api/v1/payments/',
        data={'amount': '500.00', 'currency': 'INR'},
        format='json',
        HTTP_X_MERCHANT_KEY=key_secret,
        HTTP_IDEMPOTENCY_KEY='dup_order_1',
    )
    assert first.status_code == 201
    assert second.status_code == 201
    assert first.data['id'] == second.data['id']
    assert Payment.objects.filter(merchant=merchant).count() == 1
    assert MerchantBalance.objects.get(merchant=merchant).pending_balance == Decimal('500.00')


@pytest.mark.django_db
def test_invalid_x_merchant_key_rejected(api_client, merchant_with_api_key):
    _, key_id, _ = merchant_with_api_key
    resp_bad_secret = api_client.post(
        '/api/v1/payments/',
        data={'amount': '100.00', 'currency': 'INR'},
        format='json',
        HTTP_X_MERCHANT_KEY='sk_live_invalid',
    )
    resp_key_id_only = api_client.post(
        '/api/v1/payments/',
        data={'amount': '100.00', 'currency': 'INR'},
        format='json',
        HTTP_X_MERCHANT_KEY=key_id,
    )
    assert resp_bad_secret.status_code in (401, 403)
    assert resp_key_id_only.status_code in (401, 403)
