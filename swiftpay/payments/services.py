from decimal import Decimal
from django.db import IntegrityError, transaction
from swiftpay.merchants.models import Merchant, MerchantBalance
from swiftpay.payments.models import Payment, PaymentStatus
from swiftpay.webhooks.dispatcher import dispatch_webhook_outbox
from swiftpay.webhooks.models import WebhookOutbox, OutboxStatus
import uuid

def _resolve_webhook_url(merchant: Merchant, payment_webhook_url: str = None) -> str:
    return payment_webhook_url or merchant.webhook_url or "https://webhook.site/mock-endpoint"


def _enqueue_payment_webhook(payment: Payment, event_type: str, **extra_payload) -> None:
    target_url = _resolve_webhook_url(payment.merchant, payment.webhook_url)
    outbox_id = uuid.uuid4()
    payload = {
        "event_id": str(outbox_id),
        "event": event_type,
        "payment_id": str(payment.id),
        "amount": str(payment.amount),
        "currency": payment.currency,
        "status": payment.status,
        **extra_payload,
    }
    WebhookOutbox.objects.create(
        id=outbox_id,
        merchant=payment.merchant,
        event_type=event_type,
        target_url=target_url,
        payload=payload,
        status=OutboxStatus.PENDING,
    )
    transaction.on_commit(lambda oid=outbox_id: dispatch_webhook_outbox(oid))


def process_payment_creation(
    merchant: Merchant,
    amount: Decimal,
    currency: str,
    idempotency_key: str = None,
    webhook_url: str = None,
):
    clean_webhook_url = webhook_url.strip() if isinstance(webhook_url, str) and webhook_url.strip() else None

    if idempotency_key:
        existing = Payment.objects.filter(merchant=merchant, idempotency_key=idempotency_key).first()
        if existing:
            return existing

    try:
        with transaction.atomic():
            payment = Payment.objects.create(
                merchant=merchant,
                amount=amount,
                currency=currency,
                status=PaymentStatus.INITIATED,
                idempotency_key=idempotency_key,
                webhook_url=clean_webhook_url,
            )

            balance, _ = MerchantBalance.objects.select_for_update().get_or_create(merchant=merchant)
            balance.pending_balance += amount
            balance.save()

            _enqueue_payment_webhook(payment, "payment.initiated")
            return payment
    except IntegrityError:
        if idempotency_key:
            existing = Payment.objects.filter(merchant=merchant, idempotency_key=idempotency_key).first()
            if existing:
                return existing
        raise

def process_payment_capture(payment: Payment):
    with transaction.atomic():
        locked_payment = Payment.objects.select_for_update().get(id=payment.id)
        if locked_payment.status not in [PaymentStatus.INITIATED, PaymentStatus.AUTHORIZED]:
            raise ValueError(f"Payment cannot be captured from status {locked_payment.status}")
            
        locked_payment.status = PaymentStatus.CAPTURED
        locked_payment.save()
        
        payment.status = PaymentStatus.CAPTURED 

        balance = MerchantBalance.objects.select_for_update().get(merchant=payment.merchant)
        balance.pending_balance -= payment.amount
        balance.available_balance += payment.amount
        balance.save()
        
        _enqueue_payment_webhook(locked_payment, "payment.captured")
        return payment

def process_payment_settle(payment: Payment):
    """Transition a captured payment to settled and emit payment.settled webhook."""
    with transaction.atomic():
        locked_payment = Payment.objects.select_for_update().get(id=payment.id)
        if locked_payment.status != PaymentStatus.CAPTURED:
            raise ValueError(f"Payment cannot be settled from status {locked_payment.status}")

        locked_payment.status = PaymentStatus.SETTLED
        locked_payment.save()
        payment.status = PaymentStatus.SETTLED

        _enqueue_payment_webhook(locked_payment, "payment.settled")
        return payment

def process_payment_fail(payment: Payment, reason: str = "Failed"):
    with transaction.atomic():
        locked_payment = Payment.objects.select_for_update().get(id=payment.id)
        if locked_payment.status not in [PaymentStatus.INITIATED, PaymentStatus.AUTHORIZED]:
            raise ValueError(f"Payment cannot be failed from status {locked_payment.status}")
            
        locked_payment.status = PaymentStatus.FAILED
        locked_payment.save()
        
        payment.status = PaymentStatus.FAILED 

        balance = MerchantBalance.objects.select_for_update().get(merchant=payment.merchant)
        balance.pending_balance -= payment.amount
        balance.save()
        
        _enqueue_payment_webhook(locked_payment, "payment.failed", reason=reason)
        return payment
