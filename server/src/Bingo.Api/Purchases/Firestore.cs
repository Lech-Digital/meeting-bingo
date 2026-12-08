using Google.Api.Gax;
using Google.Apis.Auth.OAuth2;
using Google.Cloud.Firestore;
using Microsoft.Extensions.Options;

namespace Bingo.Api.Purchases;

public sealed class FirebaseOptions
{
    public const string Section = "Firebase";

    /// <summary>The Firebase project: ID tokens must be issued for it, and its Firestore holds the entitlements.</summary>
    public string ProjectId { get; set; } = "meeting-bingo-a52cc";

    /// <summary>A service account JSON with Firestore write access (Cloud Datastore User), on one line.</summary>
    public string CredentialsJson { get; set; } = "";

    /// <summary>The Firestore emulator (host:port) is used instead of production when FIRESTORE_EMULATOR_HOST is set.</summary>
    public static bool EmulatorConfigured => !string.IsNullOrEmpty(Environment.GetEnvironmentVariable("FIRESTORE_EMULATOR_HOST"));

    public bool Configured => EmulatorConfigured || !string.IsNullOrWhiteSpace(CredentialsJson);
}

/// <summary>Firestore could not be used (not configured, unauthorised, down).</summary>
public sealed class StoreUnavailableException(string message, Exception? inner = null) : Exception(message, inner);

/// <summary>One Firestore client for the process, created on first use. Writes with a service account bypass the rules.</summary>
public sealed class FirestoreProvider(IOptions<FirebaseOptions> options)
{
    private readonly Lazy<FirestoreDb> _db = new(() => Create(options.Value));

    public FirestoreDb Db
    {
        get
        {
            if (!options.Value.Configured)
            {
                throw new StoreUnavailableException("Firebase:CredentialsJson is not set.");
            }

            return _db.Value;
        }
    }

    private static FirestoreDb Create(FirebaseOptions o)
    {
        var builder = new FirestoreDbBuilder { ProjectId = o.ProjectId };
        if (FirebaseOptions.EmulatorConfigured)
        {
            builder.EmulatorDetection = EmulatorDetection.EmulatorOnly;
        }
        else
        {
            builder.EmulatorDetection = EmulatorDetection.None;
            builder.GoogleCredential = CredentialFactory.FromJson<ServiceAccountCredential>(o.CredentialsJson).ToGoogleCredential();
        }

        return builder.Build();
    }
}
