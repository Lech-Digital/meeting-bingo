using System.Net;
using Google;
using Google.Apis.AndroidPublisher.v3;
using Google.Apis.AndroidPublisher.v3.Data;
using Google.Apis.Auth.OAuth2;
using Google.Apis.Services;
using Microsoft.Extensions.Options;

namespace Bingo.Api.Purchases;

/// <summary>The fields of a Google Play one-time product purchase this service decides on.</summary>
/// <param name="PurchaseState">0 purchased, 1 cancelled, 2 pending.</param>
/// <param name="AcknowledgementState">0 not yet acknowledged, 1 acknowledged.</param>
public sealed record PlayPurchase(int PurchaseState, int AcknowledgementState, string? OrderId)
{
    public const int Purchased = 0;
    public const int Pending = 2;
    public const int Acknowledged = 1;
}

/// <summary>Google Play could not be asked (not configured, unauthorised, down): nothing is decided on it.</summary>
public sealed class PlayUnavailableException(string message, Exception? inner = null) : Exception(message, inner);

public interface IPlayVerifier
{
    /// <summary>The purchase behind a token, or null when Google does not know the token for this product.</summary>
    Task<PlayPurchase?> GetAsync(string productId, string purchaseToken, CancellationToken ct);

    /// <summary>Play refunds a purchase that is not acknowledged within 3 days.</summary>
    Task AcknowledgeAsync(string productId, string purchaseToken, CancellationToken ct);

    /// <summary>Tokens of purchases refunded, charged back or cancelled since <paramref name="since"/> (Play keeps 30 days).</summary>
    Task<IReadOnlyList<string>> ListVoidedAsync(DateTimeOffset since, CancellationToken ct);
}

public sealed class GooglePlayOptions
{
    public const string Section = "GooglePlay";

    public string PackageName { get; set; } = "com.adziusmaster.meetingbingo";

    /// <summary>A service account JSON with Play Console access to the app's orders, on one line.</summary>
    public string CredentialsJson { get; set; } = "";
}

/// <summary>The Play Developer API (purchases.products), as PurePrep uses it.</summary>
public sealed partial class GooglePlayVerifier(IOptions<GooglePlayOptions> options, ILogger<GooglePlayVerifier> log) : IPlayVerifier
{
    public Task<PlayPurchase?> GetAsync(string productId, string purchaseToken, CancellationToken ct) =>
        CallAsync(async service =>
        {
            var purchase = await service.Purchases.Products.Get(options.Value.PackageName, productId, purchaseToken).ExecuteAsync(ct);
            return purchase is null
                ? null
                : new PlayPurchase(purchase.PurchaseState ?? -1, purchase.AcknowledgementState ?? 0, purchase.OrderId);
        });

    public Task AcknowledgeAsync(string productId, string purchaseToken, CancellationToken ct) =>
        CallAsync<object>(async service =>
        {
            await service.Purchases.Products
                .Acknowledge(new ProductPurchasesAcknowledgeRequest(), options.Value.PackageName, productId, purchaseToken)
                .ExecuteAsync(ct);
            return null;
        });

    public async Task<IReadOnlyList<string>> ListVoidedAsync(DateTimeOffset since, CancellationToken ct) =>
        await CallAsync<List<string>>(async service =>
        {
            var tokens = new List<string>();
            string? page = null;
            do
            {
                var request = service.Purchases.Voidedpurchases.List(options.Value.PackageName);
                request.StartTime = since.ToUnixTimeMilliseconds();
                request.MaxResults = 1000;
                request.Token = page;
                var response = await request.ExecuteAsync(ct);
                tokens.AddRange((response.VoidedPurchases ?? []).Select(v => v.PurchaseToken).OfType<string>());
                page = response.TokenPagination?.NextPageToken;
            }
            while (!string.IsNullOrEmpty(page));

            return tokens;
        }) ?? [];

    /// <summary>Google not knowing the token (404, 410, 400) is an answer: null. Anything else throws.</summary>
    private async Task<T?> CallAsync<T>(Func<AndroidPublisherService, Task<T?>> call)
        where T : class
    {
        if (string.IsNullOrWhiteSpace(options.Value.CredentialsJson))
        {
            NotConfigured();
            throw new PlayUnavailableException("GooglePlay:CredentialsJson is not set.");
        }

        var credential = CredentialFactory.FromJson<ServiceAccountCredential>(options.Value.CredentialsJson)
            .ToGoogleCredential()
            .CreateScoped(AndroidPublisherService.Scope.Androidpublisher);
        using var service = new AndroidPublisherService(new BaseClientService.Initializer
        {
            HttpClientInitializer = credential,
            ApplicationName = "CalledIt",
        });

        try
        {
            return await call(service);
        }
        catch (GoogleApiException e) when (e.HttpStatusCode is HttpStatusCode.NotFound or HttpStatusCode.Gone or HttpStatusCode.BadRequest)
        {
            return null;
        }
        catch (Exception e) when (e is not OperationCanceledException)
        {
            Unavailable(e.GetType().Name, e is GoogleApiException api ? (int)api.HttpStatusCode : 0);
            throw new PlayUnavailableException("Google Play could not be asked.", e);
        }
    }

    [LoggerMessage(LogLevel.Warning, "GooglePlay:CredentialsJson is not set: purchases cannot be verified")]
    private partial void NotConfigured();

    [LoggerMessage(LogLevel.Warning, "Google Play could not be asked: {ExceptionType} {Status}")]
    private partial void Unavailable(string exceptionType, int status);
}
