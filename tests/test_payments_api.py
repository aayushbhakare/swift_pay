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


@pytest.mark.django_db
def test_create_payment_with_basic_auth_header(api_client, merchant_with_api_key):
    import base64
    merchant, key_id, key_secret = merchant_with_api_key
    token = base64.b64encode(f'{key_id}:{key_secret}'.encode('utf-8')).decode('utf-8')
    response = api_client.post(
        '/api/v1/payments/',
        data={'amount': '59000.00', 'currency': 'INR', 'webhook_url': 'https://example.com/webhooks/swiftpay/'},
        format='json',
        HTTP_AUTHORIZATION=f'Basic {token}',
    )
    assert response.status_code == 201
    assert response.data['amount'] == '59000.00'
    outbox = WebhookOutbox.objects.get(merchant=merchant)
    assert outbox.target_url == 'https://example.com/webhooks/swiftpay/'


@pytest.mark.django_db
def test_webhook_dispatcher_signs_hmac_and_blocks_loopback(monkeypatch, settings, merchant_with_api_key):
    import hashlib
    import hmac
    import json
    from types import SimpleNamespace
    from swiftpay.webhooks.dispatcher import dispatch_webhook_outbox
    from swiftpay.webhooks.models import OutboxStatus

    merchant, _, _ = merchant_with_api_key
    settings.DEBUG = False
    settings.SWIFTPAY_WEBHOOK_SECRET = 'shared_test_secret'

    outbox = WebhookOutbox.objects.create(
        merchant=merchant,
        event_type='payment.captured',
        target_url='https://example.com/api/webhooks/swiftpay/',
        payload={'event': 'payment.captured', 'payment_id': 'abc', 'amount': '59000.00'},
    )

    captured = {}

    def fake_post(url, data=None, headers=None, timeout=None):
        captured['url'] = url
        captured['data'] = data
        captured['headers'] = headers
        return SimpleNamespace(status_code=200, text='ok')

    monkeypatch.setattr('swiftpay.webhooks.dispatcher.socket.getaddrinfo', lambda h, p: [(None, None, None, None, ('93.184.216.34', 0))])
    monkeypatch.setattr('swiftpay.webhooks.dispatcher.requests.post', fake_post)

    assert dispatch_webhook_outbox(outbox.id) is True
    outbox.refresh_from_db()
    assert outbox.status == OutboxStatus.DELIVERED
    expected_sig = hmac.new(b'shared_test_secret', captured['data'], hashlib.sha256).hexdigest()
    assert captured['headers']['X-SwiftPay-Signature'] == expected_sig
    assert json.loads(captured['data'].decode('utf-8'))['event'] == 'payment.captured'

    # SSRF check blocks loopback when DEBUG=False
    bad_outbox = WebhookOutbox.objects.create(
        merchant=merchant,
        event_type='payment.captured',
        target_url='http://127.0.0.1:8000/api/webhooks/swiftpay/',
        payload={'event': 'payment.captured'},
    )
    monkeypatch.setattr('swiftpay.webhooks.dispatcher.socket.getaddrinfo', lambda h, p: [(None, None, None, None, ('127.0.0.1', 0))])
    assert dispatch_webhook_outbox(bad_outbox.id) is False
    bad_outbox.refresh_from_db()
    assert bad_outbox.status == OutboxStatus.FAILED


@pytest.mark.django_db
def test_merchant_webhook_summary_endpoint(api_client, merchant_with_api_key):
    from rest_framework_simplejwt.tokens import RefreshToken
    from swiftpay.webhooks.models import OutboxStatus

    merchant, _, _ = merchant_with_api_key
    WebhookOutbox.objects.create(
        merchant=merchant,
        event_type='payment.captured',
        target_url='https://example.com/hook',
        payload={'event': 'payment.captured'},
        status=OutboxStatus.DELIVERED,
    )
    WebhookOutbox.objects.create(
        merchant=merchant,
        event_type='payment.initiated',
        target_url='https://example.com/hook',
        payload={'event': 'payment.initiated'},
        status=OutboxStatus.FAILED,
        last_error='HTTP 400: Invalid signature',
    )

    access = str(RefreshToken.for_user(merchant.user).access_token)
    resp = api_client.get('/api/v1/merchants/webhooks/', HTTP_AUTHORIZATION=f'Bearer {access}')
    assert resp.status_code == 200
    assert resp.data['total'] == 2
    assert resp.data['delivered'] == 1
    assert resp.data['failed'] == 1
    assert resp.data['delivery_rate'] == 50.0
    assert len(resp.data['recent']) == 2
    assert 'configured' in resp.data['signing']


@pytest.mark.django_db
def test_webhook_signing_diagnostics_and_retry(monkeypatch, settings, api_client, merchant_with_api_key):
    import hashlib
    import hmac
    from types import SimpleNamespace
    from rest_framework_simplejwt.tokens import RefreshToken
    from swiftpay.webhooks.models import OutboxStatus

    merchant, _, _ = merchant_with_api_key
    settings.DEBUG = False
    settings.SWIFTPAY_WEBHOOK_SECRET = '  trimmed_secret_2027\n'

    outbox = WebhookOutbox.objects.create(
        merchant=merchant,
        event_type='payment.captured',
        target_url='https://example.com/api/webhooks/swiftpay/',
        payload={'event': 'payment.captured', 'payment_id': 'pay_1', 'amount': '29500.00'},
        status=OutboxStatus.FAILED,
        last_error='HTTP 400: Invalid signature',
    )

    captured = {}

    def fake_post(url, data=None, headers=None, timeout=None):
        captured['headers'] = headers
        captured['data'] = data
        return SimpleNamespace(status_code=200, text='{"status":"ok"}')

    monkeypatch.setattr('swiftpay.webhooks.dispatcher.socket.getaddrinfo', lambda h, p: [(None, None, None, None, ('93.184.216.34', 0))])
    monkeypatch.setattr('swiftpay.webhooks.dispatcher.requests.post', fake_post)

    access = str(RefreshToken.for_user(merchant.user).access_token)
    retry_resp = api_client.post(
        f'/api/v1/merchants/webhooks/{outbox.id}/retry/',
        HTTP_AUTHORIZATION=f'Bearer {access}',
    )
    assert retry_resp.status_code == 200
    assert retry_resp.data['delivered'] is True
    assert retry_resp.data['item']['status'] == OutboxStatus.DELIVERED
    assert retry_resp.data['signing']['configured'] is True
    assert retry_resp.data['signing']['source'] == 'env'
    assert retry_resp.data['signing']['has_outer_whitespace'] is True
    assert retry_resp.data['signing']['length'] == len('trimmed_secret_2027')
    expected_sig = hmac.new(b'trimmed_secret_2027', captured['data'], hashlib.sha256).hexdigest()
    assert captured['headers']['X-SwiftPay-Signature'] == expected_sig

    # Another merchant cannot retry this outbox item
    other_user = User.objects.create_user(username='other@example.com', email='other@example.com', password='Password123!')
    Merchant.objects.create(user=other_user, name='Other Merchant')
    other_access = str(RefreshToken.for_user(other_user).access_token)
    iso_resp = api_client.post(
        f'/api/v1/merchants/webhooks/{outbox.id}/retry/',
        HTTP_AUTHORIZATION=f'Bearer {other_access}',
    )
    assert iso_resp.status_code == 404


@pytest.mark.django_db
def test_settle_payment_endpoint_transitions_captured_and_enqueues_webhook(api_client, merchant_with_api_key):
    from rest_framework_simplejwt.tokens import RefreshToken
    from swiftpay.payments.services import process_payment_capture, process_payment_creation

    merchant, _, _ = merchant_with_api_key
    payment = process_payment_creation(merchant=merchant, amount=Decimal('59000.00'), currency='INR')
    process_payment_capture(payment)

    access = str(RefreshToken.for_user(merchant.user).access_token)
    settle_resp = api_client.post(
        f'/api/v1/payments/{payment.id}/settle/',
        HTTP_AUTHORIZATION=f'Bearer {access}',
    )
    assert settle_resp.status_code == 200
    assert settle_resp.data['status'] == PaymentStatus.SETTLED

    payment.refresh_from_db()
    assert payment.status == PaymentStatus.SETTLED
    balance = MerchantBalance.objects.get(merchant=merchant)
    assert balance.available_balance == Decimal('59000.00')
    assert balance.pending_balance == Decimal('0.00')
    assert WebhookOutbox.objects.filter(merchant=merchant, event_type='payment.settled').exists()

    # Re-settling or settling non-captured payment fails with 400
    second_resp = api_client.post(
        f'/api/v1/payments/{payment.id}/settle/',
        HTTP_AUTHORIZATION=f'Bearer {access}',
    )
    assert second_resp.status_code == 400

    initiated = process_payment_creation(merchant=merchant, amount=Decimal('100.00'), currency='INR')
    bad_state_resp = api_client.post(
        f'/api/v1/payments/{initiated.id}/settle/',
        HTTP_AUTHORIZATION=f'Bearer {access}',
    )
    assert bad_state_resp.status_code == 400

    # Cross-merchant isolation returns 404
    other_user = User.objects.create_user(username='other_settle@example.com', email='other_settle@example.com', password='Password123!')
    Merchant.objects.create(user=other_user, name='Other Merchant')
    other_access = str(RefreshToken.for_user(other_user).access_token)
    iso_resp = api_client.post(
        f'/api/v1/payments/{payment.id}/settle/',
        HTTP_AUTHORIZATION=f'Bearer {other_access}',
    )
    assert iso_resp.status_code == 404
