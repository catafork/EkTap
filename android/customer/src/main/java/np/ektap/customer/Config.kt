package np.ektap.customer

object Config {
    /** The hosted EkTap server. */
    const val API_URL = "https://ektap-two.vercel.app/api/"

    /** The website page that signs a passenger in for the app (src/pages/AppSignIn.tsx). */
    const val WEB_SIGN_IN = "https://ektap-two.vercel.app/app-sign-in"

    /** Where that page hands the sign-in back to the app. */
    const val SIGNED_IN_RETURN = "np.ektap.customer://signed-in"

    /** Where the server's page sends the passenger after paying with eSewa or Khalti (server/payments.ts). */
    const val PAID_RETURN = "np.ektap.customer://paid"

    /** Clerk signs passengers in, as on the website. Its publishable key is public by design; never the secret key. */
    const val CLERK_PUBLISHABLE_KEY = "pk_test_c3VpdGVkLXRhcGlyLTYyNzEuY2xlcmsuYWNjb3VudHMuZGV2JA"
}
