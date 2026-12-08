using System.Security.Cryptography;
using System.Text;
using Google.Cloud.Firestore;

namespace Bingo.Api.Purchases;

public sealed record VerifyPurchaseRequest(string? ProductId, string? PurchaseToken, string? Nickname);

public sealed record VerifyPurchaseResponse(IReadOnlyList<string> Entitlements);

public enum VerifyOutcome
{
    Granted,

    /// <summary>Unknown product, or a malformed token or nickname.</summary>
    Invalid,

    /// <summary>The nickname is not the caller's (userNicks/{uid} and users/{nickname}.uid must both agree).</summary>
    NotYourNickname,

    /// <summary>Google does not know the token for this product.</summary>
    UnknownPurchase,

    /// <summary>Google knows it, but it is pending or cancelled.</summary>
    NotPurchased,

    /// <summary>The purchase already unlocks the maximum number of accounts.</summary>
    TooManyAccounts,

    /// <summary>Google Play or Firestore could not be used: try again later; nothing was granted.</summary>
    Unavailable,
}

public sealed record VerifyResult(VerifyOutcome Outcome, IReadOnlyList<string> Entitlements);

/// <summary>
/// Google Play purchases of store products (premium card themes). The server only believes Google: a product is
/// granted once Google confirms the purchase and it has been acknowledged (Play refunds unacknowledged purchases after
/// 3 days). If acknowledging fails nothing is granted, and the app sends the purchase again on its next start.
/// </summary>
public sealed partial class PurchaseBook(FirestoreProvider store, IPlayVerifier play, ILogger<PurchaseBook> log)
{
    /// <summary>In-app products that can be granted. Keep in sync with src/purchases.ts and docs/play-products.md.</summary>
    public static readonly IReadOnlySet<string> Products = new HashSet<string>(StringComparer.Ordinal) { "themes_all" };

    /// <summary>One Play purchase may unlock a few accounts of the same person (reinstall, guest → Google).</summary>
    public const int MaxAccountsPerPurchase = 5;

    public async Task<VerifyResult> VerifyAsync(string uid, VerifyPurchaseRequest request, CancellationToken ct)
    {
        if (string.IsNullOrEmpty(uid)
            || request.ProductId is null || !Products.Contains(request.ProductId)
            || request.PurchaseToken is not { Length: >= 10 and <= 4096 }
            || request.Nickname is not { Length: >= 1 and <= 40 } || request.Nickname.Contains('/', StringComparison.Ordinal))
        {
            return Fail(VerifyOutcome.Invalid);
        }

        var productId = request.ProductId;
        var token = request.PurchaseToken;
        var nickname = request.Nickname;

        try
        {
            var db = store.Db;
            var nick = await db.Document($"userNicks/{uid}").GetSnapshotAsync(ct);
            var user = await db.Document($"users/{nickname}").GetSnapshotAsync(ct);
            if (!nick.Exists || !nick.TryGetValue("nickname", out string claimed) || claimed != nickname
                || !user.Exists || !user.TryGetValue("uid", out string owner) || owner != uid)
            {
                return Fail(VerifyOutcome.NotYourNickname);
            }

            var purchase = await play.GetAsync(productId, token, ct);
            if (purchase is null)
            {
                return Fail(VerifyOutcome.UnknownPurchase);
            }

            if (purchase.PurchaseState != PlayPurchase.Purchased)
            {
                return Fail(VerifyOutcome.NotPurchased);
            }

            // Acknowledge first: if it fails nothing is granted and the app retries on its next start.
            if (purchase.AcknowledgementState != PlayPurchase.Acknowledged)
            {
                await play.AcknowledgeAsync(productId, token, ct);
            }

            var purchaseRef = db.Document($"purchases/{TokenId(token)}");
            var userRef = user.Reference;
            var granted = await db.RunTransactionAsync(async tx =>
            {
                var record = await tx.GetSnapshotAsync(purchaseRef, ct);
                var uids = record.Exists && record.TryGetValue("uids", out List<string> stored) ? stored : [];
                if (!uids.Contains(uid) && uids.Count >= MaxAccountsPerPurchase)
                {
                    return false;
                }

                var fields = new Dictionary<string, object?>
                {
                    ["productId"] = productId,
                    ["orderId"] = purchase.OrderId,
                    ["uids"] = FieldValue.ArrayUnion(uid),
                    ["nicknames"] = FieldValue.ArrayUnion(nickname),
                    ["updatedAt"] = FieldValue.ServerTimestamp,
                };
                if (!record.Exists)
                {
                    fields["createdAt"] = FieldValue.ServerTimestamp;
                }

                tx.Set(purchaseRef, fields, SetOptions.MergeAll);
                tx.Set(userRef, new Dictionary<string, object> { ["entitlements"] = FieldValue.ArrayUnion(productId) }, SetOptions.MergeAll);
                return true;
            }, cancellationToken: ct);

            if (!granted)
            {
                return Fail(VerifyOutcome.TooManyAccounts);
            }

            var after = await userRef.GetSnapshotAsync(ct);
            var entitlements = after.TryGetValue("entitlements", out List<string> list) ? list : [productId];
            Granted(productId);
            return new VerifyResult(VerifyOutcome.Granted, entitlements);
        }
        catch (PlayUnavailableException)
        {
            return Fail(VerifyOutcome.Unavailable);
        }
        catch (StoreUnavailableException)
        {
            return Fail(VerifyOutcome.Unavailable);
        }
        catch (Exception e) when (e is Grpc.Core.RpcException or InvalidOperationException)
        {
            StoreFailed(e.GetType().Name);
            return Fail(VerifyOutcome.Unavailable);
        }
    }

    /// <summary>Purchase tokens are kept only as a hash.</summary>
    internal static string TokenId(string token) => Convert.ToHexStringLower(SHA256.HashData(Encoding.UTF8.GetBytes(token)));

    private static VerifyResult Fail(VerifyOutcome outcome) => new(outcome, []);

    [LoggerMessage(LogLevel.Information, "Granted {ProductId}")]
    private partial void Granted(string productId);

    [LoggerMessage(LogLevel.Warning, "Firestore could not be used: {ExceptionType}")]
    private partial void StoreFailed(string exceptionType);
}
