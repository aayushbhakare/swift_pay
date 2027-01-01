import hashlib
import hmac
import ipaddress
import json
import logging
import socket
from urllib.parse import urlparse

import requests
from django.conf import settings
from django.utils import timezone

from swiftpay.webhooks.models import OutboxStatus, WebhookOutbox

logger = logging.getLogger('swiftpay.webhooks')
MOCK_WEBHOOK_URL = 'https://webhook.site/mock-endpoint'


def _is_safe_webhook_url(url: str) -> bool:
    parsed = urlparse(url)
    if parsed.scheme not in ('http', 'https') or not parsed.hostname:
        return False
    if settings.DEBUG:
        return True
    try:
        addr_infos = socket.getaddrinfo(parsed.hostname, None)
    except socket.gaierror:
        return False
    for info in addr_infos:
        ip = ipaddress.ip_address(info[4][0])
        if ip.is_private or ip.is_loopback or ip.is_link_local or ip.is_reserved or ip.is_multicast:
            return False
    return True


def _sign_payload(secret: str, body_bytes: bytes) -> str:
    return hmac.new(secret.encode('utf-8'), body_bytes, hashlib.sha256).hexdigest()


def dispatch_webhook_outbox(outbox_id) -> bool:
    outbox = WebhookOutbox.objects.select_related('merchant').filter(id=outbox_id).first()
    if not outbox or not outbox.target_url or outbox.target_url == MOCK_WEBHOOK_URL:
        return False

    if not _is_safe_webhook_url(outbox.target_url):
        outbox.status = OutboxStatus.FAILED
        outbox.last_error = 'Blocked unsafe webhook target URL'
        outbox.save(update_fields=['status', 'last_error', 'updated_at'])
        return False

    body_bytes = json.dumps(outbox.payload).encode('utf-8')
    secret = outbox.merchant.webhook_secret or getattr(settings, 'SWIFTPAY_WEBHOOK_SECRET', '')
    headers = {'Content-Type': 'application/json'}
    if secret:
        headers['X-SwiftPay-Signature'] = _sign_payload(secret, body_bytes)

    try:
        resp = requests.post(outbox.target_url, data=body_bytes, headers=headers, timeout=8)
        if 200 <= resp.status_code < 300:
            outbox.status = OutboxStatus.DELIVERED
            outbox.last_error = None
            outbox.save(update_fields=['status', 'last_error', 'updated_at'])
            return True
        outbox.status = OutboxStatus.FAILED
        outbox.retry_count += 1
        outbox.last_error = f'HTTP {resp.status_code}: {resp.text[:300]}'
        outbox.next_retry_at = timezone.now()
        outbox.save(update_fields=['status', 'retry_count', 'last_error', 'next_retry_at', 'updated_at'])
        return False
    except Exception as exc:
        logger.warning('Webhook delivery failed for %s: %s', outbox.id, exc)
        outbox.status = OutboxStatus.FAILED
        outbox.retry_count += 1
        outbox.last_error = str(exc)[:500]
        outbox.next_retry_at = timezone.now()
        outbox.save(update_fields=['status', 'retry_count', 'last_error', 'next_retry_at', 'updated_at'])
        return False
