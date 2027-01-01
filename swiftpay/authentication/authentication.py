import base64
from rest_framework.authentication import BaseAuthentication
from rest_framework.exceptions import AuthenticationFailed
from swiftpay.merchants.models import Merchant


class APIKeyAuthentication(BaseAuthentication):
    def _extract_raw_key(self, request):
        direct_key = request.META.get('HTTP_X_MERCHANT_KEY')
        if direct_key:
            return direct_key

        auth_header = request.META.get('HTTP_AUTHORIZATION', '')
        if not auth_header:
            return None

        parts = auth_header.split(' ', 1)
        if len(parts) != 2 or parts[0].lower() != 'basic':
            return None

        try:
            decoded = base64.b64decode(parts[1].strip()).decode('utf-8')
        except Exception:
            raise AuthenticationFailed('Invalid Basic authorization header')

        if ':' not in decoded:
            raise AuthenticationFailed('Invalid API Key')
        return decoded

    def authenticate(self, request):
        api_key = self._extract_raw_key(request)
        if not api_key:
            return None

        merchant = Merchant.lookup_by_api_key(api_key)
        if not merchant:
            raise AuthenticationFailed('Invalid API Key')

        if merchant.user:
            request.merchant = merchant
            return (merchant.user, api_key)

        raise AuthenticationFailed('API Key not associated with a user')
