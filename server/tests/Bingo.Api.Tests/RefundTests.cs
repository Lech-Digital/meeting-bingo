using System.Net.Http.Headers;
using System.Net.Http.Json;
using Bingo.Api.Purchases;
using Microsoft.Extensions.DependencyInjection;

namespace Bingo.Api.Tests;

/// <summary>Refunded purchases: the themes they unlocked are taken back, once.</summary>
public sealed class RefundTests(ApiFactory app) : IClassFixture<ApiFactory>, IDisposable
{
    private readonly HttpClient _http = app.CreateClient();

    public void Dispose()
    {
        app.Play.Down = false;
        app.Play.Voided.Clear();
        _http.Dispose();
    }

    private async Task Grant(string uid, string nickname, string token)
    {
        using var request = new HttpRequestMessage(HttpMethod.Post, "/purchases/verify")
        {
            Content = JsonContent.Create(new { productId = "themes_all", purchaseToken = token, nickname }),
        };
        request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", ApiFactory.IdToken(uid));
        (await _http.SendAsync(request)).EnsureSuccessStatusCode();
    }

    private async Task<List<string>> Entitlements(string nickname)
    {
        var user = await app.Db.Document($"users/{nickname}").GetSnapshotAsync();
        return user.TryGetValue("entitlements", out List<string> list) ? list : [];
    }

    private async Task<int> Run()
    {
        using var scope = app.Services.CreateScope();
        return await scope.ServiceProvider.GetRequiredService<Refunds>().RevokeVoidedAsync(CancellationToken.None);
    }

    [Fact]
    public async Task ARefund_TakesTheThemesBackFromEveryAccountItUnlocked()
    {
        var (uid1, nick1) = await app.Account();
        var (uid2, nick2) = await app.Account();
        var token = app.Play.Buy();
        await Grant(uid1, nick1, token);
        await Grant(uid2, nick2, token);

        app.Play.Voided.Add(token);
        await Run();

        (await Entitlements(nick1)).Should().BeEmpty();
        (await Entitlements(nick2)).Should().BeEmpty();
        var record = await app.Db.Document($"purchases/{PurchaseBook.TokenId(token)}").GetSnapshotAsync();
        record.ContainsField("revokedAt").Should().BeTrue();
    }

    [Fact]
    public async Task OtherPurchases_AreNotTouched()
    {
        var (uid, nick) = await app.Account();
        var kept = app.Play.Buy();
        await Grant(uid, nick, kept);

        app.Play.Voided.Add(app.Play.Buy());
        app.Play.Voided.Add("never-recorded-token");
        await Run();

        (await Entitlements(nick)).Should().Equal("themes_all");
    }

    [Fact]
    public async Task ARefund_IsRevokedOnce()
    {
        var (uid, nick) = await app.Account();
        var token = app.Play.Buy();
        await Grant(uid, nick, token);
        app.Play.Voided.Add(token);

        (await Run()).Should().Be(1);
        (await Run()).Should().Be(0);
    }

    [Fact]
    public async Task WhilePlayIsDown_NothingChanges()
    {
        var (uid, nick) = await app.Account();
        var token = app.Play.Buy();
        await Grant(uid, nick, token);
        app.Play.Voided.Add(token);
        app.Play.Down = true;

        var run = Run;
        await run.Should().ThrowAsync<PlayUnavailableException>();
        (await Entitlements(nick)).Should().Equal("themes_all");
    }
}
