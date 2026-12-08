using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Security.Cryptography;
using Bingo.Api.Purchases;
using Microsoft.IdentityModel.Tokens;

namespace Bingo.Api.Tests;

/// <summary>POST /purchases/verify: who may call it, what Google must say, and what is written.</summary>
public sealed class PurchaseTests(ApiFactory app) : IClassFixture<ApiFactory>, IDisposable
{
    private readonly HttpClient _http = app.CreateClient();

    public void Dispose()
    {
        app.Play.Down = false;
        app.Play.AcknowledgeDown = false;
        _http.Dispose();
    }

    private async Task<HttpResponseMessage> Verify(string? idToken, string? productId, string? purchaseToken, string? nickname)
    {
        using var request = new HttpRequestMessage(HttpMethod.Post, "/purchases/verify")
        {
            Content = JsonContent.Create(new { productId, purchaseToken, nickname }),
        };
        if (idToken is not null)
        {
            request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", idToken);
        }

        return await _http.SendAsync(request);
    }

    private Task<HttpResponseMessage> Verify(string uid, string nickname, string purchaseToken, bool guest = false) =>
        Verify(ApiFactory.IdToken(uid, guest), "themes_all", purchaseToken, nickname);

    private async Task<List<string>?> Entitlements(string nickname)
    {
        var user = await app.Db.Document($"users/{nickname}").GetSnapshotAsync();
        return user.TryGetValue("entitlements", out List<string> list) ? list : null;
    }

    private static async Task<string?> Error(HttpResponseMessage response) =>
        (await response.Content.ReadFromJsonAsync<Dictionary<string, string>>())?["error"];

    [Fact]
    public async Task APurchase_IsAcknowledgedThenGranted()
    {
        var (uid, nick) = await app.Account();
        var token = app.Play.Buy();

        var response = await Verify(uid, nick, token);

        response.StatusCode.Should().Be(HttpStatusCode.OK);
        (await response.Content.ReadFromJsonAsync<VerifyPurchaseResponse>())!.Entitlements.Should().Equal("themes_all");
        app.Play.Acknowledged[token].Should().Be(1);
        (await Entitlements(nick)).Should().Equal("themes_all");
        var user = await app.Db.Document($"users/{nick}").GetSnapshotAsync();
        user.GetValue<long>("totalWins").Should().Be(2, "the rest of the profile is untouched");
    }

    [Fact]
    public async Task ThePurchaseRecord_KeepsOnlyAHashOfTheToken()
    {
        var (uid, nick) = await app.Account();
        var token = app.Play.Buy();

        (await Verify(uid, nick, token)).EnsureSuccessStatusCode();

        var record = await app.Db.Document($"purchases/{PurchaseBook.TokenId(token)}").GetSnapshotAsync();
        record.Exists.Should().BeTrue();
        record.GetValue<string>("productId").Should().Be("themes_all");
        record.GetValue<List<string>>("uids").Should().Equal(uid);
        record.GetValue<List<string>>("nicknames").Should().Equal(nick);
        record.ToDictionary().Values.OfType<string>().Should().NotContain(token);
    }

    [Fact]
    public async Task AGuestAccount_CanBuyToo()
    {
        var (uid, nick) = await app.Account();

        var response = await Verify(uid, nick, app.Play.Buy(), guest: true);

        response.StatusCode.Should().Be(HttpStatusCode.OK);
    }

    [Fact]
    public async Task Restoring_AnAcknowledgedPurchase_GrantsWithoutAcknowledgingAgain()
    {
        var (uid, nick) = await app.Account();
        var token = app.Play.Buy(acknowledged: PlayPurchase.Acknowledged);

        (await Verify(uid, nick, token)).EnsureSuccessStatusCode();
        (await Verify(uid, nick, token)).EnsureSuccessStatusCode();

        app.Play.Acknowledged.Should().NotContainKey(token);
        (await Entitlements(nick)).Should().Equal("themes_all");
    }

    [Theory]
    [InlineData(PlayPurchase.Pending)]
    [InlineData(1)] // cancelled
    public async Task APendingOrCancelledPurchase_IsNotGranted(int state)
    {
        var (uid, nick) = await app.Account();
        var token = app.Play.Buy(state);

        var response = await Verify(uid, nick, token);

        response.StatusCode.Should().Be(HttpStatusCode.Conflict);
        (await Error(response)).Should().Be("not-purchased");
        app.Play.Acknowledged.Should().NotContainKey(token);
        (await Entitlements(nick)).Should().BeNull();
    }

    [Fact]
    public async Task ATokenGoogleDoesNotKnow_IsNotGranted()
    {
        var (uid, nick) = await app.Account();

        var response = await Verify(uid, nick, "made-up-token-0123456789");

        response.StatusCode.Should().Be(HttpStatusCode.NotFound);
        (await Entitlements(nick)).Should().BeNull();
    }

    [Theory]
    [InlineData("theme_free_money", "play-token-0123456789", "x")]
    [InlineData("themes_all", "short", "x")]
    [InlineData("themes_all", "play-token-0123456789", "")]
    [InlineData("themes_all", "play-token-0123456789", null)]
    [InlineData("themes_all", "play-token-0123456789", "a/b")]
    [InlineData(null, "play-token-0123456789", "x")]
    public async Task ABadRequest_IsRefused(string? productId, string purchaseToken, string? nickname)
    {
        var (uid, _) = await app.Account();

        var response = await Verify(ApiFactory.IdToken(uid), productId, purchaseToken, nickname);

        response.StatusCode.Should().Be(HttpStatusCode.BadRequest);
    }

    [Fact]
    public async Task SomeoneElsesNickname_IsRefused()
    {
        var (_, alice) = await app.Account();
        var (mallory, _) = await app.Account();
        var token = app.Play.Buy();

        var response = await Verify(mallory, alice, token);

        response.StatusCode.Should().Be(HttpStatusCode.Forbidden);
        (await Error(response)).Should().Be("not-your-nickname");
        (await Entitlements(alice)).Should().BeNull();
        app.Play.Acknowledged.Should().NotContainKey(token);
    }

    [Fact]
    public async Task ANicknameMappingThatTheProfileDoesNotConfirm_IsRefused()
    {
        // Mallory points her userNicks at Alice's nickname; Alice's profile still names Alice's uid.
        var (_, alice) = await app.Account();
        var (mallory, _) = await app.Account();
        await app.Db.Document($"userNicks/{mallory}").SetAsync(new Dictionary<string, object> { ["nickname"] = alice });

        var response = await Verify(mallory, alice, app.Play.Buy());

        response.StatusCode.Should().Be(HttpStatusCode.Forbidden);
        (await Entitlements(alice)).Should().BeNull();
    }

    [Fact]
    public async Task OnePurchase_UnlocksAtMostFiveAccounts()
    {
        var token = app.Play.Buy();
        var accounts = new List<(string Uid, string Nickname)>();
        for (var i = 0; i < PurchaseBook.MaxAccountsPerPurchase; i++)
        {
            var account = await app.Account();
            accounts.Add(account);
            (await Verify(account.Uid, account.Nickname, token)).EnsureSuccessStatusCode();
        }

        var (extra, extraNick) = await app.Account();
        var sixth = await Verify(extra, extraNick, token);
        var again = await Verify(accounts[0].Uid, accounts[0].Nickname, token);

        sixth.StatusCode.Should().Be(HttpStatusCode.Forbidden);
        (await Error(sixth)).Should().Be("too-many-accounts");
        (await Entitlements(extraNick)).Should().BeNull();
        again.StatusCode.Should().Be(HttpStatusCode.OK, "an account already unlocked keeps working");
    }

    [Fact]
    public async Task WhenGooglePlayIsDown_NothingIsGranted()
    {
        var (uid, nick) = await app.Account();
        app.Play.Down = true;

        var response = await Verify(uid, nick, app.Play.Buy());

        response.StatusCode.Should().Be(HttpStatusCode.ServiceUnavailable);
        (await Entitlements(nick)).Should().BeNull();
    }

    [Fact]
    public async Task WhenAcknowledgingFails_NothingIsGranted_AndARetryWorks()
    {
        var (uid, nick) = await app.Account();
        var token = app.Play.Buy();
        app.Play.AcknowledgeDown = true;

        var failed = await Verify(uid, nick, token);
        app.Play.AcknowledgeDown = false;
        var retried = await Verify(uid, nick, token);

        failed.StatusCode.Should().Be(HttpStatusCode.ServiceUnavailable);
        retried.StatusCode.Should().Be(HttpStatusCode.OK);
        app.Play.Acknowledged[token].Should().Be(1);
    }

    [Fact]
    public async Task WithoutAValidFirebaseIdToken_TheCallIsRefused()
    {
        var (uid, nick) = await app.Account();
        var token = app.Play.Buy();
        var otherKey = new RsaSecurityKey(RSA.Create(2048)) { KeyId = "test-key" };

        var none = await Verify(null, "themes_all", token, nick);
        var otherProject = await Verify(ApiFactory.IdToken(uid, audience: "some-other-project"), "themes_all", token, nick);
        var otherIssuer = await Verify(ApiFactory.IdToken(uid, issuer: "https://securetoken.google.com/some-other-project"), "themes_all", token, nick);
        var expired = await Verify(ApiFactory.IdToken(uid, expiresIn: TimeSpan.FromHours(-2)), "themes_all", token, nick);
        var forged = await Verify(ApiFactory.IdToken(uid, key: otherKey), "themes_all", token, nick);

        new[] { none, otherProject, otherIssuer, expired, forged }.Select(r => r.StatusCode)
            .Should().AllBeEquivalentTo(HttpStatusCode.Unauthorized);
        (await Entitlements(nick)).Should().BeNull();
        app.Play.Acknowledged.Should().NotContainKey(token);
    }

    [Fact]
    public async Task TheWebApp_MayCallFromTheBrowser_OtherSitesMayNot()
    {
        async Task<HttpResponseMessage> Preflight(string origin)
        {
            using var request = new HttpRequestMessage(HttpMethod.Options, "/purchases/verify");
            request.Headers.Add("Origin", origin);
            request.Headers.Add("Access-Control-Request-Method", "POST");
            request.Headers.Add("Access-Control-Request-Headers", "authorization,content-type");
            return await _http.SendAsync(request);
        }

        var ours = await Preflight("https://meeting-bingo-a52cc.web.app");
        var theirs = await Preflight("https://evil.example");

        ours.Headers.GetValues("Access-Control-Allow-Origin").Should().Equal("https://meeting-bingo-a52cc.web.app");
        theirs.Headers.Contains("Access-Control-Allow-Origin").Should().BeFalse();
    }
}
