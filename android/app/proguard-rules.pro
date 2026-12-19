# kotlinx.serialization: keep generated serializers for API DTOs.
-keepattributes *Annotation*, InnerClasses, Signature, Exceptions
-keep,includedescriptorclasses class np.ektap.conductor.data.net.**$$serializer { *; }
-keepclassmembers class np.ektap.conductor.data.net.** {
    *** Companion;
    kotlinx.serialization.KSerializer serializer(...);
}
# Retrofit service interfaces use generic signatures at runtime.
-keep,allowobfuscation,allowshrinking interface retrofit2.Call
-keep,allowobfuscation,allowshrinking class kotlin.coroutines.Continuation
-keep interface np.ektap.conductor.data.net.EkTapApi { *; }
