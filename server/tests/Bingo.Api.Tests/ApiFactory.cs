using System.Collections.Concurrent;
using System.Security.Claims;
using System.Security.Cryptography;
using Bingo.Api.Purchases;
using Google.Cloud.Firestore;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using Microsoft.IdentityModel.JsonWebTokens;
using Microsoft.IdentityModel.Protocols.OpenIdConnect;
using Microsoft.IdentityModel.Tokens;

namespace Bingo.Api.Tests;

/// <summary>
/// The API with a fake Google Play and test-signed Firebase ID tokens, writing to the Firestore emulator
/// (FIRESTORE_EMULATOR_HOST): run `npm run test:server` from the repository root.
/// </summary>
public sealed class ApiFactory : WebApplicationFactory<Program>
{
    public const string ProjectId = "demo-bingo-server";
    public const string Issuer = "https://securetoken.google.com/" + ProjectId;

    private static readonly RsaSecurityKey SigningKey = new(RSA.Create(2048)) { KeyId = "test-key" };

    public FakePlay Play { get; } = new();

    public FirestoreDb Db => Services.GetRequiredService<FirestoreProvider>().Db;

    protected override void ConfigureWebHost(IWebHostBuilder builder)
    {
        if (!FirebaseOptions.EmulatorConfigured)
        {
            throw new InvalidOperationException("Run the tests with the Firestore emulator: npm run test:server (repository root).");
        }

        builder.UseEnvironment("Testing");
        builder.UseSetting("Firebase:ProjectId", ProjectId);
        builder.UseSetting("GooglePlay:CredentialsJson", "{\"fake\":true}");
        // The tests run the refund check themselves (RefundTests), not on a timer.
        builder.UseSetting("Refunds:IntervalHours", "0");
        builder.ConfigureServices(services =>
        {
            services.RemoveAll<IPlayVerifier>();
            services.AddSingleton<IPlayVerifier>(Play);
            services.PostConfigure<JwtBearerOptions>(JwtBearerDefaults.AuthenticationScheme, o =>
            {
                // Google's keys are swapped for a test key; issuer and audience checks stay as in production.
                o.Authority = null;
                o.Configuration = new OpenIdConnectConfiguration { Issuer = Issuer };
                o.TokenValidationParameters.IssuerSigningKey = SigningKey;
            });
        });
    }

    /// <summary>A Firebase ID token as the Auth service issues it. Guests have sign_in_provider "anonymous".</summary>
    public static string IdToken(string uid, bool guest = false, string audience = ProjectId, string issuer = Issuer,
        TimeSpan? expiresIn = null, SecurityKey? key = null)
    {
        var now = DateTime.UtcNow;
        var expires = now + (expiresIn ?? TimeSpan.FromHours(1));
        return new JsonWebTokenHandler().CreateToken(new SecurityTokenDescriptor
        {
            Issuer = issuer,
            Audience = audience,
            IssuedAt = expires < now ? expires.AddMinutes(-5) : now,
            NotBefore = expires < now ? expires.AddMinutes(-5) : now,
            Expires = expires,
            Subject = new ClaimsIdentity(
            [
                new Claim("sub", uid),
                new Claim("user_id", uid),
            ]),
            Claims = new Dictionary<string, object>
            {
                ["firebase"] = new Dictionary<string, object> { ["sign_in_provider"] = guest ? "anonymous" : "google.com" },
            },
            SigningCredentials = new SigningCredentials(key ?? SigningKey, SecurityAlgorithms.RsaSha256),
        });
    }

    /// <summary>A signed-in account that has claimed a nickname (both documents agree, as the app writes them).</summary>
    public async Task<(string Uid, string Nickname)> Account(string? nickname = null)
    {
        var uid = "u" + Guid.NewGuid().ToString("N")[..12];
        nickname ??= "nick" + Guid.NewGuid().ToString("N")[..8];
        await Db.Document($"userNicks/{uid}").SetAsync(new Dictionary<string, object> { ["nickname"] = nickname });
        await Db.Document($"users/{nickname}").SetAsync(new Dictionary<string, object>
        {
            ["nickname"] = nickname,
            ["uid"] = uid,
            ["totalWins"] = 2,
        });
        return (uid, nickname);
    }
}

/// <summary>Google Play as the tests need it: known tokens, and outages on demand.</summary>
public sealed class FakePlay : IPlayVerifier
{
    public ConcurrentDictionary<string, PlayPurchase> Purchases { get; } = new();

    public ConcurrentDictionary<string, int> Acknowledged { get; } = new();

    public bool Down { get; set; }

    public bool AcknowledgeDown { get; set; }

    /// <summary>Tokens Play lists as voided (refunded, charged back, cancelled).</summary>
    public ConcurrentBag<string> Voided { get; } = [];

    /// <summary>A new purchase token Google knows, for themes_all.</summary>
    public string Buy(int state = PlayPurchase.Purchased, int acknowledged = 0)
    {
        var token = "play-token-" + Guid.NewGuid().ToString("N");
        Purchases[token] = new PlayPurchase(state, acknowledged, "GPA.0000-" + token[^6..]);
        return token;
    }

    public Task<PlayPurchase?> GetAsync(string productId, string purchaseToken, CancellationToken ct)
    {
        if (Down)
        {
            throw new PlayUnavailableException("down");
        }

        return Task.FromResult(productId == "themes_all" && Purchases.TryGetValue(purchaseToken, out var p) ? p : null);
    }

    public Task<IReadOnlyList<string>> ListVoidedAsync(DateTimeOffset since, CancellationToken ct) =>
        Down ? throw new PlayUnavailableException("down") : Task.FromResult<IReadOnlyList<string>>([.. Voided]);

    public Task AcknowledgeAsync(string productId, string purchaseToken, CancellationToken ct)
    {
        if (AcknowledgeDown)
        {
            throw new PlayUnavailableException("down");
        }

        Acknowledged.AddOrUpdate(purchaseToken, 1, (_, n) => n + 1);
        Purchases[purchaseToken] = Purchases[purchaseToken] with { AcknowledgementState = PlayPurchase.Acknowledged };
        return Task.CompletedTask;
    }
}
