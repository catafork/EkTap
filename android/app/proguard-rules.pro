# kotlinx.serialization: keep generated serializers for @Serializable classes.
-keepattributes *Annotation*, InnerClasses, Signature, Exceptions
-keep,includedescriptorclasses class np.ektap.conductor.**$$serializer { *; }
-keepclassmembers @kotlinx.serialization.Serializable class np.ektap.conductor.** {
    *** Companion;
    kotlinx.serialization.KSerializer serializer(...);
}
# Retrofit service interfaces use generic signatures at runtime.
-keep,allowobfuscation,allowshrinking interface retrofit2.Call
-keep,allowobfuscation,allowshrinking class kotlin.coroutines.Continuation
-keep interface np.ektap.conductor.data.net.EkTapApi { *; }
