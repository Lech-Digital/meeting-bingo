using Google.Cloud.Firestore;

namespace Bingo.Api.Purchases;

public sealed class RefundOptions
{
    public const string Section = "Refunds";

    /// <summary>How often Play's voided purchases are checked. 0 turns the check off.</summary>
    public double IntervalHours { get; set; } = 6;
}

/// <summary>
/// Takes back what a refunded, charged-back or cancelled purchase unlocked: Play's voided purchases are matched to
/// purchases/{sha256(token)}, the product is removed from the entitlements of every nickname it unlocked, and the
/// record is marked revoked so it is done once. The app then shows the themes as locked again (wins still unlock them).
/// </summary>
public sealed partial class Refunds(FirestoreProvider store, IPlayVerifier play, ILogger<Refunds> log)
{
    /// <summary>Play lists voided purchases of the last 30 days at most.</summary>
    public static readonly TimeSpan Window = TimeSpan.FromDays(30);

    /// <summary>Returns how many purchases were revoked in this run.</summary>
    public async Task<int> RevokeVoidedAsync(CancellationToken ct)
    {
        var tokens = await play.ListVoidedAsync(DateTimeOffset.UtcNow - Window + TimeSpan.FromMinutes(5), ct);
        var db = store.Db;
        var revoked = 0;
        foreach (var token in tokens.Distinct(StringComparer.Ordinal))
        {
            var purchaseRef = db.Document($"purchases/{PurchaseBook.TokenId(token)}");
            var done = await db.RunTransactionAsync(async tx =>
            {
                var record = await tx.GetSnapshotAsync(purchaseRef, ct);
                if (!record.Exists || record.ContainsField("revokedAt")
                    || !record.TryGetValue("productId", out string productId))
                {
                    return false;
                }

                var nicknames = record.TryGetValue("nicknames", out List<string> list) ? list : [];
                foreach (var nickname in nicknames.Where(n => !string.IsNullOrEmpty(n) && !n.Contains('/', StringComparison.Ordinal)))
                {
                    tx.Set(db.Document($"users/{nickname}"),
                        new Dictionary<string, object> { ["entitlements"] = FieldValue.ArrayRemove(productId) }, SetOptions.MergeAll);
                }

                tx.Set(purchaseRef, new Dictionary<string, object> { ["revokedAt"] = FieldValue.ServerTimestamp }, SetOptions.MergeAll);
                return true;
            }, cancellationToken: ct);
            if (done)
            {
                revoked++;
            }
        }

        if (revoked > 0)
        {
            Revoked(revoked);
        }

        return revoked;
    }

    [LoggerMessage(LogLevel.Information, "Revoked {Count} refunded purchase(s)")]
    private partial void Revoked(int count);
}

/// <summary>Runs <see cref="Refunds"/> on a timer. A failed run (Play or Firestore down) is logged and retried next time.</summary>
public sealed partial class RefundWatcher(IServiceProvider services, Microsoft.Extensions.Options.IOptions<RefundOptions> options,
    ILogger<RefundWatcher> log) : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        if (options.Value.IntervalHours <= 0)
        {
            return;
        }

        // A first run soon after start, then on the interval.
        var delay = TimeSpan.FromMinutes(1);
        while (!stoppingToken.IsCancellationRequested)
        {
            try
            {
                await Task.Delay(delay, stoppingToken);
            }
            catch (OperationCanceledException)
            {
                return;
            }

            delay = TimeSpan.FromHours(options.Value.IntervalHours);
            try
            {
                using var scope = services.CreateScope();
                await scope.ServiceProvider.GetRequiredService<Refunds>().RevokeVoidedAsync(stoppingToken);
            }
            catch (Exception e) when (e is not OperationCanceledException)
            {
                Failed(e.GetType().Name);
            }
        }
    }

    [LoggerMessage(LogLevel.Warning, "Refund check failed: {ExceptionType}")]
    private partial void Failed(string exceptionType);
}
