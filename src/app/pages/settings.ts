import { Component, OnInit, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ApiService, errorText } from '../core/api.service';
import { ExotelSettings, MailSettings } from '../core/models';

@Component({
  selector: 'app-settings',
  imports: [FormsModule],
  template: `
    <h1>Settings</h1>
    @if (message()) { <div class="msg" [class.ok]="ok()" [class.err]="!ok()">{{ message() }}</div> }
    <div class="card">
      <h2>Email I send from</h2>
      @if (s(); as m) {
        @if (m.custom) {
          <p>Your emails go out from <b>{{ m.email }}</b>.</p>
        } @else if (m.defaultAvailable) {
          <p class="muted">You have not added your own email, so the server's default email is used. Add yours below to send from it.</p>
        } @else {
          <p class="muted">No email is set up yet. Add yours below to send campaigns.</p>
        }
      }
      <label>Your email (Gmail address)</label>
      <input [(ngModel)]="email" placeholder="you@gmail.com" autocomplete="off">
      <label>App password (16 characters, not your normal Gmail password)</label>
      <input type="password" [(ngModel)]="password" placeholder="{{ s()?.custom ? 'Leave empty to keep the saved one' : 'abcd efgh ijkl mnop' }}" autocomplete="new-password">
      <p class="muted">Google Account, Security, turn on 2-Step Verification, then App passwords. The password is checked with Google when you save, and stored encrypted. It is never shown again.</p>
      <details style="margin:8px 0"><summary class="muted">Other provider (not Gmail)</summary>
        <label>SMTP host</label><input [(ngModel)]="host" placeholder="smtp.gmail.com">
        <label>Port</label><input type="number" [(ngModel)]="port" placeholder="587">
      </details>
      <div class="row" style="margin-top:12px">
        <button (click)="save()" [disabled]="busy()">Save and check</button>
        @if (s()?.custom) { <button class="danger" (click)="remove()" [disabled]="busy()">Remove my email</button> }
      </div>
    </div>
    <div class="card">
      <h2>Exotel (SMS and calls through the internet, no phone needed)</h2>
      @if (x(); as m) {
        @if (m.custom) {
          <p>Campaigns set to Exotel use your account <b>{{ m.accountSid }}</b>.</p>
        } @else if (m.defaultAvailable) {
          <p class="muted">You have not added your own Exotel account, so the server's default account is used. Add yours below to use it instead.</p>
        } @else {
          <p class="muted">No Exotel account is set up yet. Add yours below to send SMS and place calls with Exotel.</p>
        }
      }
      <div class="row">
        <div style="flex:1;min-width:200px"><label>Account SID</label><input [(ngModel)]="xo.accountSid" autocomplete="off"></div>
        <div style="flex:1;min-width:200px"><label>Region</label>
          <select [(ngModel)]="xo.subdomain">
            <option value="api.in.exotel.com">India (api.in.exotel.com)</option>
            <option value="api.exotel.com">Singapore (api.exotel.com)</option>
          </select></div>
      </div>
      <div class="row">
        <div style="flex:1;min-width:200px"><label>API key</label><input [(ngModel)]="xo.apiKey" autocomplete="off"></div>
        <div style="flex:1;min-width:200px"><label>API token</label>
          <input type="password" [(ngModel)]="xo.apiToken" placeholder="{{ x()?.custom ? 'Leave empty to keep the saved one' : '' }}" autocomplete="new-password"></div>
      </div>
      <p class="muted">Exotel dashboard, Settings, API Settings. The key and token are checked with Exotel when you save. The token is stored encrypted and never shown again.</p>
      <div class="row">
        <div style="flex:1;min-width:200px"><label>Caller ID for calls (your ExoPhone)</label><input [(ngModel)]="xo.callerId" placeholder="08012345678"></div>
        <div style="flex:1;min-width:200px"><label>Sender for SMS (empty = same as caller ID)</label><input [(ngModel)]="xo.smsFrom"></div>
      </div>
      <div class="row">
        <div style="flex:1;min-width:200px"><label>DLT entity id (India SMS)</label><input [(ngModel)]="xo.dltEntityId"></div>
        <div style="flex:1;min-width:200px"><label>Default call flow (app) id</label><input [(ngModel)]="xo.defaultAppId" placeholder="e.g. 1234567"></div>
      </div>
      <div class="row" style="margin-top:12px">
        <button (click)="saveExotel()" [disabled]="busy()">Save and check</button>
        @if (x()?.custom) { <button class="danger" (click)="removeExotel()" [disabled]="busy()">Remove my Exotel account</button> }
      </div>
    </div>
    @if (x()?.custom || x()?.defaultAvailable) {
      <div class="card">
        <h2>Test Exotel</h2>
        <p class="muted">These send a real SMS or place a real call and may cost credit.</p>
        <label>Phone number</label>
        <input [(ngModel)]="xTestTo" placeholder="+911234567890">
        <label>SMS text (in India it must match an approved DLT template)</label>
        <input [(ngModel)]="xTestBody">
        <label>DLT template id for that text (India)</label>
        <input [(ngModel)]="xTestDlt">
        <div class="row" style="margin-top:12px">
          <button class="ghost" (click)="testExotelSms()" [disabled]="busy()">Send test SMS</button>
          <button class="ghost" (click)="testExotelCall()" [disabled]="busy()">Place test call</button>
        </div>
      </div>
    }
    <div class="card">
      <h2>Send a test email</h2>
      <label>Send to</label>
      <input [(ngModel)]="testTo" placeholder="any email address">
      <div class="row" style="margin-top:12px"><button class="ghost" (click)="test()" [disabled]="busy()">Send test</button></div>
    </div>`
})
export class SettingsPage implements OnInit {
  private api = inject(ApiService);
  s = signal<MailSettings | null>(null);
  busy = signal(false);
  message = signal('');
  ok = signal(false);
  email = ''; password = ''; host = ''; port: number | null = null; testTo = '';
  x = signal<ExotelSettings | null>(null);
  xo = { accountSid: '', apiKey: '', apiToken: '', subdomain: 'api.in.exotel.com', callerId: '', smsFrom: '', dltEntityId: '', defaultAppId: '' };
  xTestTo = ''; xTestBody = ''; xTestDlt = '';

  ngOnInit() { this.load(); this.loadExotel(); }

  private applyExotel(m: ExotelSettings) {
    this.x.set(m);
    this.xo = {
      accountSid: m.accountSid ?? '', apiKey: m.apiKey ?? '', apiToken: '', subdomain: m.subdomain ?? 'api.in.exotel.com',
      callerId: m.callerId ?? '', smsFrom: m.smsFrom ?? '', dltEntityId: m.dltEntityId ?? '', defaultAppId: m.defaultAppId ?? ''
    };
  }
  loadExotel() { this.api.exotelSettings().subscribe({ next: m => this.applyExotel(m), error: e => this.say(errorText(e), false) }); }
  saveExotel() {
    if (!this.xo.accountSid.trim() || !this.xo.apiKey.trim()) return this.say('Enter the Exotel account SID and API key.', false);
    this.busy.set(true);
    this.api.saveExotelSettings({ ...this.xo, accountSid: this.xo.accountSid.trim(), apiKey: this.xo.apiKey.trim() }).subscribe({
      next: m => { this.busy.set(false); this.applyExotel(m); this.say('Saved. Exotel campaigns will now use account ' + m.accountSid + '.', true); },
      error: e => { this.busy.set(false); this.say(errorText(e), false); }
    });
  }
  removeExotel() {
    if (!confirm('Remove your Exotel account? Campaigns set to Exotel will not run until you add one again.')) return;
    this.busy.set(true);
    this.api.removeExotelSettings().subscribe({
      next: m => { this.busy.set(false); this.applyExotel(m); this.say('Removed.', true); },
      error: e => { this.busy.set(false); this.say(errorText(e), false); }
    });
  }
  testExotelSms() {
    if (!this.xTestTo.trim()) return this.say('Enter a phone number for the test.', false);
    this.busy.set(true);
    this.api.testExotelSms(this.xTestTo.trim(), this.xTestBody, this.xTestDlt.trim()).subscribe({
      next: () => { this.busy.set(false); this.say('Test SMS handed to Exotel.', true); },
      error: e => { this.busy.set(false); this.say(errorText(e), false); }
    });
  }
  testExotelCall() {
    if (!this.xTestTo.trim()) return this.say('Enter a phone number for the test.', false);
    this.busy.set(true);
    this.api.testExotelCall(this.xTestTo.trim(), this.xo.defaultAppId.trim()).subscribe({
      next: () => { this.busy.set(false); this.say('Test call started. Your phone should ring.', true); },
      error: e => { this.busy.set(false); this.say(errorText(e), false); }
    });
  }

  private say(t: string, ok: boolean) { this.message.set(t); this.ok.set(ok); }
  private apply(m: MailSettings) {
    this.s.set(m);
    this.email = m.email ?? '';
    this.host = m.custom && m.host !== 'smtp.gmail.com' ? (m.host ?? '') : '';
    this.port = m.custom && m.port !== 587 ? m.port : null;
    this.password = '';
  }
  load() { this.api.mailSettings().subscribe({ next: m => this.apply(m), error: e => this.say(errorText(e), false) }); }

  save() {
    if (!this.email.trim()) return this.say('Enter your email address.', false);
    this.busy.set(true);
    this.api.saveMailSettings({ email: this.email.trim(), password: this.password, host: this.host.trim() || undefined, port: this.port ?? undefined }).subscribe({
      next: m => { this.busy.set(false); this.apply(m); this.say('Saved. Your campaigns will now be sent from ' + m.email + '.', true); },
      error: e => { this.busy.set(false); this.say(errorText(e), false); }
    });
  }
  remove() {
    if (!confirm('Remove your email? Campaigns will use the server default email again.')) return;
    this.busy.set(true);
    this.api.removeMailSettings().subscribe({
      next: m => { this.busy.set(false); this.apply(m); this.say('Removed.', true); },
      error: e => { this.busy.set(false); this.say(errorText(e), false); }
    });
  }
  test() {
    if (!this.testTo.trim()) return this.say('Enter an address to send the test to.', false);
    this.busy.set(true);
    this.api.testMail(this.testTo.trim()).subscribe({
      next: () => { this.busy.set(false); this.say('Test email sent. Check the inbox (and spam).', true); },
      error: e => { this.busy.set(false); this.say(errorText(e), false); }
    });
  }
}
