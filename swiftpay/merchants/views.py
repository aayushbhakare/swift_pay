from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework import status
from swiftpay.merchants.models import Merchant, MerchantBalance
from swiftpay.merchants.serializers import MerchantProfileUpdateSerializer

from rest_framework.authtoken.models import Token

from swiftpay.merchants.models import ApiKey
import uuid
import secrets

from django.contrib.auth.hashers import make_password

def _issue_key_pair(merchant):
    if not merchant.user:
        raise ValueError("Merchant has no associated user")
    
    key_id = f"key_{uuid.uuid4().hex[:16]}"
    key_secret = f"sk_live_{secrets.token_hex(24)}"
    
    ApiKey.objects.update_or_create(
        merchant=merchant,
        defaults={'key_id': key_id, 'key_secret': make_password(key_secret)}
    )
    
    return key_id, key_secret

@api_view(['GET'])
@permission_classes([IsAuthenticated])
def get_merchant_balance(request):
    try:
        merchant = request.user.merchant
    except Merchant.DoesNotExist:
        return Response({"error": "No merchant associated with this user."}, status=status.HTTP_403_FORBIDDEN)

    balance, _ = MerchantBalance.objects.get_or_create(merchant=merchant)
    return Response({
        "merchant_id": str(merchant.id),
        "merchant_name": merchant.name,
        "available_balance": str(balance.available_balance),
        "pending_balance": str(balance.pending_balance),
        "currency": balance.currency,
        "last_updated_at": balance.last_updated_at.isoformat()
    })

@api_view(['POST'])
@permission_classes([IsAuthenticated])
def generate_api_key(request):
    try:
        merchant = request.user.merchant
    except Merchant.DoesNotExist:
        return Response({"error": "No merchant associated with this user."}, status=status.HTTP_403_FORBIDDEN)

    if not merchant.is_profile_complete():
        return Response({"error": "Profile incomplete. Please fill out Business Name, PAN, Bank Details, and IFSC code first."}, status=status.HTTP_400_BAD_REQUEST)

    key_id, key_secret = _issue_key_pair(merchant)
    return Response({"key_id": key_id, "key_secret": key_secret}, status=status.HTTP_201_CREATED)

from django.shortcuts import get_object_or_404
from rest_framework import generics
from rest_framework.exceptions import PermissionDenied
from swiftpay.webhooks.dispatcher import MOCK_WEBHOOK_URL, dispatch_webhook_outbox, get_webhook_signing_metadata
from swiftpay.webhooks.models import OutboxStatus, WebhookOutbox


def _serialize_webhook_item(item):
    return {
        "id": str(item.id),
        "event_type": item.event_type,
        "target_url": item.target_url,
        "status": item.status,
        "last_error": item.last_error,
        "created_at": item.created_at.isoformat(),
    }


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def get_webhook_summary(request):
    try:
        merchant = request.user.merchant
    except Merchant.DoesNotExist:
        return Response({"error": "No merchant associated with this user."}, status=status.HTTP_403_FORBIDDEN)

    qs = WebhookOutbox.objects.filter(merchant=merchant).order_by('-created_at')
    delivered = qs.filter(status=OutboxStatus.DELIVERED).count()
    failed = qs.filter(status=OutboxStatus.FAILED).count()
    attempted = delivered + failed
    delivery_rate = round((delivered / attempted) * 100, 1) if attempted > 0 else None

    recent = [_serialize_webhook_item(item) for item in qs[:10]]
    return Response({
        "configured_url": merchant.webhook_url,
        "signing": get_webhook_signing_metadata(merchant),
        "total": qs.count(),
        "delivered": delivered,
        "failed": failed,
        "delivery_rate": delivery_rate,
        "recent": recent,
    })


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def retry_webhook_outbox(request, outbox_id):
    try:
        merchant = request.user.merchant
    except Merchant.DoesNotExist:
        return Response({"error": "No merchant associated with this user."}, status=status.HTTP_403_FORBIDDEN)

    outbox = get_object_or_404(WebhookOutbox, id=outbox_id, merchant=merchant)
    if not outbox.target_url or outbox.target_url == MOCK_WEBHOOK_URL:
        return Response({"error": "Cannot retry mock or empty webhook URL."}, status=status.HTTP_400_BAD_REQUEST)

    delivered = dispatch_webhook_outbox(outbox.id)
    outbox.refresh_from_db()
    return Response({
        "delivered": delivered,
        "item": _serialize_webhook_item(outbox),
        "signing": get_webhook_signing_metadata(merchant),
    }, status=status.HTTP_200_OK)

class MerchantProfileView(generics.RetrieveUpdateAPIView):
    permission_classes = [IsAuthenticated]
    serializer_class = MerchantProfileUpdateSerializer

    def get_object(self):
        try:
            return self.request.user.merchant
        except Merchant.DoesNotExist:
            raise PermissionDenied("No merchant associated with this user.")
