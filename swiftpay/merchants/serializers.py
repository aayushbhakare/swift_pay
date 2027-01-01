from rest_framework import serializers
from swiftpay.merchants.models import ApiKey, Merchant

class MerchantProfileUpdateSerializer(serializers.ModelSerializer):
    merchant_id = serializers.UUIDField(source='id', read_only=True)
    business_name = serializers.CharField(source='name', max_length=255, required=False, allow_null=True)
    email = serializers.EmailField(source='user.email', read_only=True)
    phone_number = serializers.CharField(read_only=True)
    phone_verified = serializers.BooleanField(read_only=True)
    key_id = serializers.SerializerMethodField()
    profile_complete = serializers.SerializerMethodField()

    def get_key_id(self, obj):
        try:
            return obj.api_key.key_id
        except ApiKey.DoesNotExist:
            return None

    def get_profile_complete(self, obj):
        return obj.is_profile_complete()

    class Meta:
        model = Merchant
        fields = [
            'merchant_id',
            'business_name',
            'email',
            'phone_number',
            'phone_verified',
            'trading_name',
            'entity_type',
            'pan',
            'gst',
            'bank_name',
            'account_holder_name',
            'account_number',
            'ifsc_code',
            'business_address',
            'webhook_url',
            'key_id',
            'profile_complete',
        ]
