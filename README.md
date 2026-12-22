# FB20
Played around to understand why my engine failed.

[**Run the FB20 simulator**](https://barrykoech.github.io/FB20/)

## Flat-4 Teardown Simulator · Phase 5.5

This simulator models a naturally aspirated 2012 Subaru Impreza 2.0i. The Rev 12 engine, live pressure trace, gauges and stereo sound share the crankshaft clock. Drive mode couples the engine to a five-speed manual and both axles. The engine, intake, exhaust, transmission and road sounds are synthesized in real time. No audio samples or network connection are required.

## Start here

Open the [live simulator](https://barrykoech.github.io/FB20/) and hold **Start engine** until the engine catches. For an offline copy, run `node build.cjs` and open **FB20-Phase-5.5.html** in the parent folder. See [publishing instructions](PUBLISH.md) for updating the optimized GitHub Pages site in `docs/`.

## Watch the engine run in exploded view

1. In **Free rev**, **Dyno** or **Drive**, select **Explode** or move the slider. RPM, throttle, sound and the selected mode carry through. If the engine is off, press and hold the **Hold start** button in the model until it catches. Drive still requires the clutch.
2. Hold down **W** or the **Hold rev** button. Slide up on the button to ease off. Release to return to the throttle set by the pedal or **Hold** slider.
3. At step eight, choose **1/40×** to follow the pistons, crank and valve lift. The firing indicator follows the 1–3–2–4 order. The warm glow above each piston marks the simulated heat release. The sound and gauges stay at actual speed.
4. **Assemble** restores the exterior while the engine keeps running. For a stopped engine with detached parts and a hand crank, select **Service**.

The exploded view offsets or hides assemblies for visibility. The simulation still treats the engine as assembled. Each rod stays connected to its crankpin and piston. The spark plugs and valves move out with their banks so you can see the crowns.

## Drive the five-speed manual

1. Choose **Drive** on level ground. The car starts in neutral with the clutch pressed. Hold **Start engine** or **S** until it catches. For a driver's perspective choose **Mixer → Cabin**.
2. Drag the orange lever from **N** left along the horizontal slot and up into **1**, or tap **1**. With **Assist** on, tap **22%** beside Throttle on flat, dry asphalt with no extra payload. Then tap **Release** beside Clutch. The pedal eases through the marked bite zone as engine and gearbox speeds approach each other.
3. At about 30 km/h, tap **Lift**, press the clutch, choose **2**, release the clutch and reapply throttle. For a downshift, select the lower gear with the clutch pressed. Above 8 km/h a white tick and rpm readout give the target. Blip the throttle to bring the tachometer to the tick before releasing the clutch. The marker leaves the throttle under your control.
4. To stop, lift, apply the brake and press the clutch before rpm drops below idle. Select **N**. If the engine stalls, press the clutch and hold Start again. Stop fully before choosing **R**. Reverse travel gives a negative speed.
5. Under **Road load**, try a positive grade with the brake held, first gear selected and the clutch pressed. Above a 3.5% uphill grade the brake can hold briefly after release. Try adding payload and compare the clutch temperature, acceleration and fuel use. Trip consumption includes idle fuel and appears after 100 m.
6. **Reset drive** stops the vehicle in neutral and resets the pedals, grade, payload, trip and clutch heat. It keeps the engine temperature, road surface, Assist, ABS and TCS settings. Switching out of Drive also clears the trip. Apply thermal presets with both the engine and the vehicle stopped.

### Practice launches and shifts

- **Hill starts** — With the brake pressed, choose Dry, set grade to +8% and add 350 kg of payload. Engage first. The throttle shortcut rises to 33%. Apply it, release the brake and tap clutch Release. Try the same launch with 22% on the slider and watch the rpm drop. For a reverse uphill start, use a negative grade.
- **Manual clutch** — Turn Assist off to remove the progressive release and driving hints. Use the clutch slider for a smooth launch. Move from 100% (pedal down) slowly through the shaded 64–28% band toward 0% (pedal up). The three sliders stay where you leave them for one-finger operation. The Release button or letting go of Shift now releases quickly. The throttle button stays at 22%. A sudden clutch release can stall the engine.
- **Gear changes** — Drag from the current gear through the neutral crossbar and into a slot, or tap a destination. The selection takes effect when you lift your finger. Drag outside the gate to cancel. If the clutch is engaged and the shaft speeds differ enough, a rejected gear change makes a short grinding sound. A repeated input during the same scrape cannot retrigger it.
- **Grip** — Choose Dry, Wet or Gravel under Road load. ABS and TCS have independent switches. Watch the indicator beside the lever, front and rear slip and braking distance on the trip counter. With traction control enabled, a hard launch can briefly reduce engine output and apply the brake on a spinning axle. With ABS disabled, hard braking can lock the wheels.

### Drivetrain and road model### Drivetrain and road model

The [2012 Impreza specification sheet](https://www.subaru.ca/content/7907/media/general/download/2011eblast/2012_impreza_specs_en_specificationsheet.pdf#page=12) supplies the transmission ratios and five-door reference values. The model uses a 1,320 kg car, a 2.645 m wheelbase and a drag coefficient of 0.33. [Subaru's model overview](https://www.subaru.ca/content/7907/media/general/download/nyas/docs/2012subaruimprezaspecs.pdf#page=1) describes the manual car's viscous centre coupling and hill-start assistance.

| 1st | 2nd | 3rd | 4th | 5th | Reverse | Final drive |
| --- | --- | --- | --- | --- | --- | --- |
| 3.454 | 1.888 | 1.296 | 0.972 | 0.738 | 3.333 | 4.111 |

The 1,200 Hz model tracks the crank, gearbox input, transmission output and front and rear wheel speeds separately. The clutch limits transmitted torque. Slip generates heat and sustained overheating reduces grip. Synchronizers bring the input shaft to the new speed during shifts. The wheels can turn the engine on overrun. A 50/50 centre differential shares torque and a viscous element resists differences in axle speed.

The transmission and wheels are connected by an equivalent elastic shaft. A small amount of angular free play separates the drive and coast sides of the teeth. Once that gap closes, the shaft winds up and releases against damping. The simulated clunk depends on contact speed. At steady load crank speed follows the selected ratio. During a torque reversal shaft deflection and tire slip can briefly change the relationship between rpm and road speed. The engine rolls with crank reaction and pitches under acceleration and braking. Reduced motion and the inspection views keep the assembly in its rest frame.

The tire curves peak at an estimated slip ratio and then lose grip as the tires slide. The signed slip display compares tread and road velocities with a low-speed floor of 4.6 m/s to keep it stable near rest. ABS adjusts front and rear hydraulic pressures separately above 1.6 m/s. The simulated road load includes longitudinal weight transfer, rolling resistance, aerodynamic drag, grade and road airflow through the radiator.

| Surface | Peak friction coefficient | Slip at peak | Simulated stop with ABS | Simulated stop without ABS |
| --- | ---: | ---: | ---: | ---: |
| Dry asphalt | 0.98 | 13.9% | 41.5 m | 50.0 m |
| Wet asphalt | 0.63 | 11.5% | 62.7 m | 88.9 m |
| Gravel | 0.46 | 19.0% | 84.9 m | 98.7 m |

These are regression examples from the simulated car in neutral at 100 km/h, 20 °C, level road, 1,395 kg and full brake from the start of the measurement. They exclude reaction time. The grip coefficients and slip targets are estimates. The results are for comparing simulator settings only.

The model assumes a 75 kg driver, 0–350 kg of extra payload, 0.309 m rolling radius, 2.12 m² frontal area and 91% driveline efficiency. Shaft stiffness and damping, mount behaviour, clutch, synchronizers, thermal fade, hill hold and assist tuning are estimates. This straight-line model represents each axle as a pair of tires with a shared speed. It omits steering, individual left/right wheel control, surface deformation and lasting damage. Gear interlocks guard against selecting reverse at speed and downshifting above 6,500 rpm. In a locked gear, a descent can drive the engine past the fuel cut.

### Listen to a drive

The optional **FB20-Phase-5.5-drive.wav** is a continuous 28-second Cabin recording of the simulator at 48 kHz. Listen for a launch at 2.25 s, a missed shift at 4.8 s, two clean upshifts at 5.3 and 8.3 s, wet asphalt at 11 s, a downshift blip at 12.9 s, ABS braking at 15 s and reverse on gravel at 20 s. These events come from the same pedal, selector and road model used in the browser.

Road and wind noise follow vehicle speed, even when coasting in neutral. Shaft speed and load set gear whine. Slip power and temperature change the clutch sound. Wet-road hiss, gravel impacts, tire scrub and the ABS pulses respond to the surface, tire motion and hydraulic intervention. These sounds and lever movements use the Engine mixer channel. The preview file stays outside the web build.

## Compare cold starts and hot restarts

1. Open the **thermometer** beside Mixer. The simulator starts with the whole engine soaked at **10 °C**. With the crank and vehicle stopped, set the ambient slider from −20 to 40 °C. Press **Cold soak** to apply it.
2. Hold **Start engine** or the panel’s **Hold to start** until combustion takes over. Letting go early interrupts the start. Compare crank time, oil pressure and the initial rise in rpm. Scroll for exhaust mist, catalyst temperature, fuel rate, air–fuel ratio, spark timing and the idle target.
3. Leave the pedal alone. As the catalyst heats, ignition timing and idle speed change. Coolant and oil take longer to warm up. Toggle **Electrical load** to hear the alternator and watch the idle controller recover from the extra load.
4. Press **Stop engine**. Restart directly to keep the heat and fuel history, or use **+10 min** after the shaft stops to simulate parked cooling. Repeated presses accumulate. Watch the block, coolant, oil and catalyst cool at different rates. Coolant may briefly gain heat from the casting after a loaded pull.
5. For a quick comparison at the same ambient setting, stop and choose **Warm engine**. This loads a warm block, 87 °C coolant, 90 °C oil and a hot converter. Both presets start a new thermal history, clear the fuel total and release the pedal. They preserve crank orientation, so time to the first firing can vary.

The temperature plot keeps up to ten minutes of history, with solid coolant and dashed oil traces. A cooling jump starts a fresh trace. **Run time** follows the current or last run. **Time since reset** includes parked cooling. Pressure is gauge pressure, viscosity is in centistokes and lambda is the air–fuel ratio divided by 14.7. An unlit engine shows a dash for mixture.

### Thermal model and limits

The crank and starter run at 1,200 Hz. The model sums fuel, indicated drive work before pumping and friction losses over each 20 ms interval. It splits remaining combustion energy between exhaust and the block. Heat moves between block, oil, coolant and radiator, with pump circulation, an assumed dyno blower and a two-speed fan. Cylinder pressure follows the shaft model. Exhaust temperatures use separate, approximate gas, catalyst and silencer responses.

- The [2012 Impreza 2.0 L thermostat inspection](https://charm.li/Subaru/2012/Impreza%20F4-2.0L%20DOHC/Repair%20and%20Diagnosis/Engine%2C%20Cooling%20and%20Exhaust/Cooling%20System/Thermostat/Service%20and%20Repair/) gives an opening range of 87–91 °C and a full-opening temperature of 98 °C. The simulated valve starts to open at the midpoint, with a short lag.
- The oil model fits two representative [Mobil 1 0W-20 viscosity values](https://www.mobil.com/en/sap/our-products/products/mobil-1-0w20), 45.5 cSt at 40 °C and 8.5 cSt at 100 °C. The Walther curve outside this interval is an extrapolation. Oil drag affects starter speed, friction, gallery pressure and cam response.
- Fuel wets the intake walls and returns as vapor. After-start enrichment fades and simulated oxygen feedback trims the mixture under light load. The warm-up schedule uses [retarded ignition to heat the catalyst](https://saemobilus.sae.org/papers/significance-high-value-ignition-retard-control-catalyst-lightoff-962077). The model estimates catalyst activity from temperature.
- The rear outlet illustration uses an approximate [53 °C gasoline exhaust dew point](https://saemobilus.sae.org/articles/thermodynamics-exhaust-gas-condensation-2017-01-9281), ambient temperature, stored water and gas flow. Droplets and visible mist are qualitative. The model assumes ordinary humidity and a healthy starter and battery.

The fan thresholds, effective heat capacities, fuel-film behavior, electrical load, starting torque, spark maps, oil pressure and idle targets are engineering estimates. Matching a particular FB20 would require measured cold-start logs, a known oil and fuel, and synchronized recordings. The simulator is for learning and comparisons.

### Response and engine movement

The starter still turns the crank through the first combustible compression. The audio graph is prepared silently at load and wakes on the start gesture. During a run, a 10 ms timer and input events advance the same 1,200 Hz simulation. Audio packets can arrive between 3D frames. Pausing, entering Service or hiding the page stops the timer. The live audio buffer targets 16 ms before browser and device latency. Offline audio renders retain their original buffering.

The throttle opens more quickly than it closes. Light pedal input during warm-up adds air before the fast-idle contribution fades. For visibility, the display amplifies mount rotation and adds a small crank-synchronized idle tremor. Displayed roll is limited to 1.65°. This leaves shaft torque and the physical mount model unchanged. Reduced Motion, Service, X-ray, sections, slow motion and isolated assemblies hold the engine steady.

### Graphics and battery use

Drag the slider next to **Explode** to position the parts and camera together. Drag all the way back to reassemble. **Explode**, **Assemble** and the step buttons animate their moves unless reduced motion is on. The first draw prepares internal meshes for inspection. In Auto on desktop, the viewer skips the screen-space ambient occlusion pass during a drag and restores it on release.

Use **Display → Graphics** to change rendering while the engine is running. The setting is saved locally when browser storage is available.

| Setting | Behavior |
| --- | --- |
| Auto | Adjusts rendering to measured frame times. On larger screens it can drop the ambient occlusion pass, then dynamic shadows, then reduce resolution. It restores detail after sustained headroom. Mobile displays start with baked contact shading and aim for up to 60 animated frames per second. |
| Quality | Keeps the highest rendering settings for the current device profile and allows its native refresh cadence. |
| Eco | Uses baked contact shading and limits animated 3D rendering to about 30 fps. Input and the last frame of each movement can trigger immediate redraws. |

**Still** means that the scene has settled. A stopped or paused engine and vehicle, stationary hand crank and stationary camera need no further animation frames. Dragging, picking a part, changing a view or cranking the engine wakes the scene. Scrolling the model off screen suspends WebGL drawing while live gauges, crank events and audio continue. Backgrounding the tab pauses the simulator. After shutdown the audio engine lets the sound decay before suspending.

The mobile profile applies when the page opens at up to 900 CSS pixels wide or the primary pointer is coarse. It keeps the previous mobile geometry. To load the desktop geometry and effects even on a phone, append `#hq` to the page URL and reload. This overrides the saved setting for that load and can use considerably more memory.

Thermal history uses a bounded buffer. The rear outlet uses a small cached 2D canvas only when the panel is visible, at up to 24 fps. The stopped engine can cool on the one-second dashboard timer while the renderer sleeps. Pause, Service and hidden tabs freeze the live model. The optional WAV files stay outside the Pages deployment.

### Test on a phone

Open the [mobile frame test](https://barrykoech.github.io/FB20/motion.html) in portrait, hold Start until the engine runs, then release. The test drives the real simulator through revs, a rotation, a two-pointer pinch, all eight teardown steps, an exploded rev and reassembly. It checks the camera, throttle, slider position and rendering scale. Results stay in the device browser. The simulator itself never downloads the test.

The phone test holds the standard Auto starting profile at Quality for a repeatable comparison. Read the build ID, scale and detail above the table. FPS measures 3D draw submissions. The p95 column reports the frame interval that 95% of sampled intervals met or beat. The last column counts gaps longer than 50 ms. The scripted inputs exclude touchscreen and mirroring latency. Test a real drag as well, and compare several runs on the same phone with the same orientation, power mode and temperature.

The phone renderer reuses a shared 864 KiB noise texture for surface grain. The GPU interpolates the texture with the original grain scales, octave weights and roughness ranges. This changes the exact speckle pattern. The first frame prepares the blending used for teardown. Hidden graphs and the parts list refresh as they approach the screen. The physics and sound clocks run independently of these display optimizations.

### Geometry retained from Phase 3.5

The builder releases its temporary geometry batches. Identical positions and normals share vertex data, preserving the original triangle order and sharp edges. The assembled exterior skips 88 enclosed meshes. Small chain parts and corrugated wire covers can switch to lighter versions at a distance. Zooming in restores the detailed chains and wire covers. On phones, the exterior can still skip enclosed parts while the camera is safely outside the casing. Approaching the case, selecting a part, moving the teardown slider, switching to Service, using X-ray, turning on airflow, isolating an assembly or entering a section restores all meshes for the device profile.

| Measurement | Previous | Phase 3.5 |
| --- | ---: | ---: |
| Desktop geometry buffers | 94.9 MB | 35.2 MB |
| Mobile geometry buffers | 58.5 MB | 22.8 MB |
| Desktop assembled triangles at 12 CSS px per unit | 1,717,480 | 1,212,840 |
| Mobile assembled triangles at 6 CSS px per unit | 1,014,598 | 734,290 |

### Rev 12 mobile comparison

Chrome on an Apple M4 Pro emulated a 390 × 844 touch screen at DPR 2. Both builds used the same mobile mesh detail, fixed 1.5 render scale and running engine with the 4,200 rpm preset. Two runs per build in opposite order sampled 96 frame intervals per view after warm-up.

| Measurement | Rev 11 | Rev 12 |
| --- | ---: | ---: |
| Orbit / close-up mean FPS | 60.01 / 60.03 | 60.02 / 60.01 |
| Orbit / close-up peak triangles | 734,296 / 1,012,018 | 729,523 / 1,005,563 |
| Orbit / close-up peak draw calls | 374 / 449 | 374 / 448 |
| Mobile geometry buffers | 22.81 MB | 22.63 MB |
| Estimated initial transfer | 595,337 bytes | 596,252 bytes |

Average 95th-percentile frame intervals changed by −0.05 ms during orbit and +0.05 ms in close-up. These are short emulation runs on a desktop GPU. They cannot establish sustained frame rates or thermal behaviour on a phone.

The memory figures cover unique base geometry attributes and indices. Total memory also includes the browser, temporary build data, alternate detail levels, textures, render targets and instances. Triangle counts are for one engine pass. Additional lighting passes, the floor and transparent surfaces affect actual GPU work. The automated tests compare re-expanded triangles, animation, selection, contact shading and restoration in inspection views. Device speed, screen size and thermal throttling affect frame rates.

The crank integrator still runs at 1,200 Hz and the stereo synthesizer still uses the audio device’s sample rate. Graphics settings only affect presentation. The tests compare every cycle event and audio sample between Auto and Eco for the same throttle sequence at 60, 90 and 120 Hz display cadences.

## Listen to the engine

Use a WebGL 2 browser. Hold **Start engine** or **S** until the engine catches. Headphones make the changes in stereo position easier to hear. Start with the volume low.

1. Open **Mixer** and choose **Engine bay**. Listen for the starter disengaging as the engine catches. Use **Solo** on **Engine** to isolate the valve gear, injectors, block and accessories. Click **Solo** again to restore the other sources.
2. With a warm engine and electrical load off, choose **Pull** in **Free rev** and let the engine settle at 4,200 rpm. Choose **Tailpipe** to hear the muffler and outlet. Switch to **Dyno**, keep the brake target at 4,200 rpm and press **Full pull**. The firing rate returns to 140 Hz. The extra charge makes each pulse stronger. Use **Release** to hear the engine pumping air through fuel cut.
3. Choose **Cabin** for the lower, softer sound through the firewall. The three listening positions work independently of the 3D camera. Use **Mute**, **Solo** and the sliders to compare individual sources. On narrow screens, tap **Done** to return to the throttle controls.
4. Leave **Rumble** off for the stock setup. Enabling it exaggerates unequal header timing without moving the valves or changing power. **Reset mix** restores the engine bay, stock timing, all three sources and 80% master volume. It preserves the master mute setting.

The optional **FB20-Phase-5.5-starts.wav** compares four simulated starts at 10 °C with the same pedal position and master gain. Each eight-second clip includes cranking, the initial flare, idle and shutdown. The 48 kHz stereo preview uses the simulator’s own engine and synthesizer.

| Listening position | Cold soak | Warm engine |
| --- | ---: | ---: |
| Engine bay | 0:00 | 0:08 |
| Tailpipe | 0:16 | 0:24 |

## Compare the Rev 12 geometry with the three photos

Open **FB20-Phase-5.5-comparison.html** locally or rebuild the optional comparison below. Slide between a supplied photo and the current engine. Choose a feature to see the photo point, the projected model point and a dashed circle showing the tolerance. **Three-quarter** removes the detachable radiator hoses to match that photo.

| Photo | Distance allowed | Rev 10 | Rev 11 | Rev 12 |
| --- | ---: | ---: | ---: | ---: |
| Top | 25.50 px | 8 of 12 | 11 of 12 | 12 of 12 |
| Front | 25.20 px | 7 of 13 | 13 of 13 | 13 of 13 |
| Three-quarter | 22.95 px | 4 of 12 | 11 of 12 | 12 of 12 |
| Combined | 3% of visible width | 19 of 37 | 35 of 37 | 37 of 37 |

Both desktop and mobile meshes now pass all 37 placement checks. Median offset fell from 1.67% of visible engine width in Rev 11 to 1.26% in Rev 12. Rerouting the upper radiator hose reduced its top-view offset from 6.90% to 2.78%. Moving the exhaust cam and its concentric cap together reduced the left cap’s three-quarter offset from 3.89% to 0.54%.

**What the percentage measures.** Six manually selected points per photograph register one perspective camera to that view. The test compares another 12 or 13 points with projected mesh centres, shaft locations and design coordinates. Some components appear in multiple views. Each observation counts once. A missing part counts as a miss. The width estimates are 850, 840 and 765 pixels respectively. A check passes when the straight-line offset in pixels is at most 3% of that width.

The 3% tolerance is unchanged. We used these same photos to adjust the geometry. The comparison measures placement on these images only. It cannot establish an overall realism percentage or validate the engine variant, surface finish, hidden geometry, motion or sound. The photos show differences in plumbing and installed accessories.

## Inspect the exterior and exhaust

1. Select **Enlarge** to fill the window. Use **Front** to see the accessory drive, **Top** for the four ribbed intake runners, and **Below** for the crossover and oil pan. Drag to orbit and scroll or pinch to zoom. **Close** returns to the dashboard.
2. Toggle **Hoses** to expose the drive. The yellow oil cap and dipstick loop, red terminal boot, intake manifold and electrical connectors have nonmetallic finishes. The rubber belt and hoses are rougher than the moulded parts. The black pulleys and spin-on oil filter are painted metal.
3. Choose **Exhaust** to isolate the assembly. Toggle **Shield** to see the two pairs of runners join. Choose **Catalyst** to open the front of the can and inspect the ceramic channels between the two probes. Choose **Catalyst** again to restore the shell, or **Whole engine** to return. These inspection controls leave engine speed and sound unchanged.
4. Use **Callouts**, **Turntable** and **Airflow** in Display to turn on the diagram aids. They start off to keep the assembled surfaces visible. The cylinder cutaway temporarily enables its own labels on larger displays and flow markers unless reduced motion is requested.
5. On desktop the vehicle locator stays at the bottom left, including while changing modes, scrolling the controls and enlarging the engine. Phones and tablets with a touch-first display, as well as windows up to 900 CSS pixels wide, omit the car in every view. On desktop the car shudders under throttle. Cold exhaust produces visible condensation which fades as the outlet warms. In **Drive** the body pitches during acceleration and braking, each rim follows its axle and the brake lamp responds to braking and hill hold. Reduced motion keeps the car still and hides the mist.

The front drive uses a six-rib belt with a modeled 1,769 mm pitch path. The alternator rotates at approximately 2.42 times crank speed. Tension is fixed and the air conditioning clutch stays open. The exterior uses geometry-based contact shading, which fades away as the engine comes apart.

Rev 12 uses a 27° included valve angle. The model uses the 104 mm intake-to-exhaust spacing reported in [Car Watch’s coverage of Subaru’s FB engine presentation](https://car.watch.impress.co.jp/docs/news/396895.html) to position the cam axes. The carrier position, chamber roof and accessory routing are estimates. The revised cam bridges, covers, rockers and timing chains follow the new shaft positions. Adjusted surface roughness, reflections and contact shading distinguish cast aluminium, moulded plastic, painted metal and rubber.

Rev 11 added reinforcement around the accessory mounts and oil pump, a pressure switch beneath the filter, corrugated conduit with separate clips, angled solenoid sockets and intake reinforcement. The lower sump uses a dark pressed-steel finish below the cast upper pan. This finish is a modelling choice informed by [the Impreza oil pan assembly](https://www.subarupartsdeal.com/parts-list/2012-subaru-impreza-sedan/engine_main/oil_pan.html) and [examples of steel replacement pans](https://www.sparepartstore24.co.uk/subaru-spares/impreza-hatchback-gp/112816/10589/oil-pan).

With the engine warm and added loads off, choose **Full pull** in **Dyno** at 4,200 rpm to see the assembled engine lean about 0.68° under 197 N·m and settle on release. A damped spring model uses the reaction torque about the crank. Estimated roll inertia is 5.4 kg·m², stiffness is 16,500 N·m/rad and damping is 240 N·m·s/rad. This visual response leaves crankshaft speed and audio events unchanged. The mount movement is gentler in the live exploded view and stops during Service, slow motion, isolation, X-ray and cutaway inspection or when reduced motion is requested.

## Run

Open **FB20-Phase-5.5.html** in a browser with WebGL 2. The standalone build includes all scripts, fonts and licenses. No installation or internet connection is required. If your browser restricts local files, use the local server route below.

To run this editable project, open a terminal in the folder containing this README and run

```sh
python3 -m http.server 8720 --bind 127.0.0.1
```

Open [the simulator](http://127.0.0.1:8720/). Reload after editing. Stop the server with Control+C.

## Inspect a cylinder

1. Select **Cutaway** or press **C**. With the engine stopped, this opens Service and exposes the hand crank. With the engine running, you can watch a live cycle, slow it down with **1/40**, or select **Service** for manual inspection.
2. Choose **Cycle** for the crank, rod, piston and head, **Head** for both gas passages, or **Rocker** for the intake mechanism. The Rocker view cuts through the near fork cheek so you can watch the roller meet the lobe. Drag to orbit, zoom to inspect, or click a part to read its description. Click a view again to recenter.
3. Select a cylinder and drag the hand crank to **465°** to see 9 mm of intake lift at neutral cam timing. Try **255°** for full exhaust lift, **360°** for valve overlap, and **0°** for firing top dead centre. **Rotate** turns through one complete cycle every eight seconds. The blue intake and orange exhaust markers appear with **Airflow** enabled.
4. Change cylinders without moving the crank. The dial and stroke readout reference the selected cylinder’s own firing top dead centre. The pressure cursor uses that same phase during live operation. Exit the cutaway to restore the previous camera. Starting teardown or isolating an assembly also closes the cutaway.

## Try the four modes

1. **Free rev** — Hold **Start engine** or **S** until the engine catches. The preset buttons apply throttle positions calibrated for a warm, unloaded engine. **Pull** settles near 4,200 rpm once warm. Cold oil and accessory loads reduce free-running speed. Net shaft torque falls toward zero because no external load absorbs power. Release the throttle with **Idle** to see fuel cut and engine braking. Scroll the left column to reach the throttle hold and presets.
2. **Dyno** — Start the engine if needed. Choose a brake target and press **Full pull** to hold full pedal. With the engine warm and extra loads off, look for approximately 197 N·m at 4,200 rpm. Change the target to 6,200 rpm to see 110 kW. Use **Release** to lift off. The brake absorbs power above the selected speed and cannot drive the engine up to that speed. Changing between live modes clears throttle hold.
3. **Drive** — Follow the [manual driving guide](#drive-the-five-speed-manual) to launch, change gears and compare how road load affects the engine.
4. **Service** — Select **Service** for manual teardown. The engine stops, ignition locks, live pressure clears and you can turn the shaft using the 720° slider, 15° buttons or **Rotate**. The independent hand drive advances the crank at 90° per second. Removed parts stop following their drives. Select **Free rev**, **Dyno** or **Drive** to return at the same slider position. The engine stays off until you start it.

Drag with one finger or the mouse to rotate. Pinch around the detail you want to inspect, or point to it and scroll. Slide two fingers together or Shift-drag to pan. Rotation becomes finer as you zoom in. Reduced motion makes the camera follow your input directly.

Click an assembly to isolate it. **X-ray** helps reveal valve and piston motion. **1/40** slows the visual cycle while engine physics and audio continue at live speed. **Pause** freezes both. **Rumble** is an optional stylized exhaust preset.

| Keyboard | Action |
| --- | --- |
| Hold S | Crank the engine. Press again while running to stop. |
| Hold W or Space | Full throttle. Space also activates a focused button. |
| E or Shift+E | Remove or replace one layer |
| P | Pause or resume a live simulation |
| C | Enter or leave the cutaway |
| Hold Shift in Drive | Press the clutch. Let go to release progressively with Assist on, quickly with Assist off. |
| 1–5 or R in Drive | Select a gear with the clutch pressed. Stop before reverse. |
| N in Drive | Select neutral |
| Hold B in Drive | Apply full brakes |
| 1–5 outside Drive | Angle, front, top, side and underside views |
| Escape | Dismiss a part card, close a section, exit the enlarged view or return from isolation |

## Source map

| File | Responsibility |
| --- | --- |
| [index.html](index.html) | Dashboard layout, controls and responsive styling |
| [js/dashboard.js](js/dashboard.js) | Modes, inputs, instrument readouts, camera, frame loop and audio packets |
| [js/orbit.js](js/orbit.js) | Pointer tracking, orbit damping, focused pinch and wheel zoom, and two-finger pan |
| [js/geometry.js](js/geometry.js) | Exact indexing of static mesh attributes |
| [js/detail.js](js/detail.js) | Visibility of enclosed parts and projected-size detail selection |
| [js/performance.js](js/performance.js) | Frame scheduling, resolution policy and power-saving profiles |
| [js/drivetrain.js](js/drivetrain.js) | Clutch, synchronizers, shaft flex and backlash, centre coupling, tire curves, ABS, traction control and vehicle motion |
| [js/driver.js](js/driver.js) | H-pattern lever, pedals, rev matching, launch assistance, road controls, warnings and trip instruments |
| [js/sim.js](js/sim.js) | 1,200 Hz crank integration, torque balance, dyno brake, valve phasing and timestamped cylinder events |
| [js/thermal.js](js/thermal.js) | Heat exchange, oil, fuelling, warm-up and cooling controls |
| [js/instruments.js](js/instruments.js) | Temperature and fuel readings, start controls and rolling history |
| [js/vapor.js](js/vapor.js) | Cached tailpipe illustration, condensate and visible mist |
| [js/cycle.js](js/cycle.js) | Cylinder pressure, heat release and pressure features for each firing |
| [js/model.js](js/model.js) | Engine geometry, cam profiles, starter, chains and service kinematics |
| [js/exhaust.js](js/exhaust.js) | Hollow runners, merges, sensor bosses, catalytic converter, shield, outlet and acoustic path lengths |
| [js/heads.js](js/heads.js) | Port branches and splitters, valve guides, seats, chamber and cam bridges |
| [js/section.js](js/section.js) | Stepped clipping planes, cylinder selection, views, pick filtering and moving labels |
| [js/kit.js](js/kit.js) and [js/look.js](js/look.js) | Geometry helpers, lighting, materials and rendering |
| [js/fx.js](js/fx.js) | Flow particles and light from combustion |
| [js/dsp.js](js/dsp.js) and [js/sound.js](js/sound.js) | Stereo synthesis, event buffering, Web Audio worklet and fallback |
| [preview.cjs](preview.cjs) and [preview-drive.cjs](preview-drive.cjs) | Reproducible stereo previews with the same model and synthesizer |
| [vendor](vendor/) | Three.js 0.186.1 with postprocessing, Archivo and IBM Plex Mono. See [licenses](vendor/LICENSES.txt). |

## Test and package

Use a current Node.js installation. The tests and build script only use files included in the project and Node built-ins.

```sh
node tests/run.cjs
node build.cjs
node build.cjs --pages
node tests/pages.cjs --verify-dist
node build.cjs --docs
node tests/pages.cjs --verify-docs
node preview.cjs
node preview-drive.cjs
```

The build writes **FB20-Phase-5.5.html** beside the project folder. The optional previews write **FB20-Phase-5.5-starts.wav** and **FB20-Phase-5.5-drive.wav** there too. Rebuild after editing to update the portable copy. Each test uses the bundled version of Three.js where needed.

For the WebGL drag regression, serve the project over local HTTP and open [tests/teardown.html](tests/teardown.html). It checks the slider against rendered part positions, camera framing, the return from Service and idle rendering at the current viewport size.

For the optional live controls test, build with `node build.cjs --pages` and run `node tests/live.cjs` in an environment with Playwright and Chromium. Set `CHROME_PATH` to use an installed Chrome binary. The test uses the local build at four screen sizes. Its 20 checks per layout exercise the ignition, touch and mouse throttle, engine and valve motion, firing order, audio signal, slow motion, desktop locator effects, mode changes and shutdown. Mobile checks also verify that the car stays out of the page and its image is never requested. The percentage records functional checks passed. The separate photo comparison above measures feature positions.

Run `node tests/photos.cjs` and `node tests/photos.cjs --mobile` for pixel offsets by feature at both detail levels. Supply the path to a previous unpacked FB20 folder as an argument to repeat the check against that build. Both profiles must pass all 37 checks. The Node tests use numeric photo coordinates and require no image files.

The optional comparison build embeds the three original PNGs in **FB20-Phase-5.5-comparison.html**. The simulator and source archive omit the photos. To rebuild the comparison with the original images, supply them in the original order and dimensions (1000 × 1000, 1000 × 1000 and 1000 × 667).

```sh
node compare.cjs top.png front.png oblique.png
```

## Geometry checks

The tests exercise the desktop and reduced-detail meshes. The figures below describe Rev 12 in model coordinates. One scene unit represents 10 mm. Valve clearances are axial measurements along the bore.

| Check | Result |
| --- | --- |
| 720° sweep at neutral and maximum modeled cam phasing | All 16 rollers tracked the cam surface within 0.003 mm |
| Closest intake and exhaust valve to the raised crown | 1.33 mm intake and 4.49 mm exhaust |
| All 16 rotating cam lobes | At least 1.32 mm to the checked head and cover surfaces |
| Upper radiator hose | Estimated minimum gaps of 2.15 mm to the belt drive and 9.32 mm to the compressor |
| Closest plug to the crown at top dead centre | 2.65 mm at desktop detail |
| Crank and rod sweep in the split case | At least 1.87 mm clearance to the case rails |
| Volume per cylinder | 498.76 cc swept and approximately 52.51 cc clearance, giving 10.50:1 |
| Head and manifold openings | Rays pass through 16 branches, 16 guides, 24 coolant holes, four cam tunnels and both manifold interfaces |
| Intake and drive | Tested all four inlet routes, the throttle blade, pulley ratios, belt tangency and wrap |
| Front exhaust | 80 tube wall probes, three open merges, a clear path to the outlet and 10.4 mm sampled pump clearance at full detail |
| Materials and sound | Checked polymer and rubber assignments, the converter clipping mask and four cylinder delays at three sample rates |
| Service and cutaway | Valve springs unload when the cams come out. Selecting any cylinder preserves the crank orientation. Section colours and clipping reset on exit. |

## Drivetrain, thermal and audio checks

- `node tests/refinement.cjs` checks 540 assisted launches across gears, temperatures, surfaces, grades, payloads and pedal delays. It also checks clutch override, missed shifts, wind-up, backlash and mount motion.
- `node tests/traction.cjs` checks axle slip, braking and wheel lock on all three surfaces, switching ABS mid-stop, TCS cuts, reverse and hill starts.
- `node tests/drivetrain.cjs` covers ratios, launches, clutch slip, stalls, shifts, grades, braking and coasting.
- `node tests/driver.cjs` exercises the driving controls. `node tests/performance.cjs` checks that different rendering schedules preserve the simulated drive.
- `node tests/drive-audio.cjs` checks gear grinding, shaft impacts, hot clutch judder, tire scrub, surface changes and ABS at 44.1, 48 and 96 kHz.
- `node tests/thermal.cjs` covers 336 starts, a 21-minute idle, the heat balance of the four engine masses, load changes, cooling, fuel cut, heat soak and restarts.
- `node tests/instruments.cjs` and `node tests/vapor.cjs` check control interlocks, the rolling temperature plot and the outlet illustration.
- `node tests/vehicle.cjs` checks plumes, throttle vibration, launch and braking pitch, pause, shutdown and reduced motion.
- `node tests/thermal-audio.cjs` checks temperature-dependent propagation, oil and fan sounds, cold and warm starts, and shutdown at three sample rates.

- `node tests/audio.cjs` checks event delivery and fuel cuts at 44.1, 48 and 96 kHz. It exercises uneven frame timing, a held limiter, lift-off and duplicate packets.
- `node tests/acoustics.cjs` measures stereo output, firing frequency, source isolation, changes in load, propagation delay, output peaks and shutdown. At 4,200 rpm the tailpipe position produced about −22.4 dBFS in Free rev and −16.5 dBFS in Dyno at full pedal, measured as the RMS of the stereo average. These are relative digital levels in the simulator.
- `node tests/bridge.cjs` compares both channels of the worklet and fallback with the same offline synthesizer in a test audio context. It also exercises startup, mute ramps, pause, Service reset and device interruption.

## Exhaust reference and sound

The [2012 Impreza parts diagram](https://www.subarupartsdeal.com/parts-list/2012-subaru-impreza-sedan/engine_mounting_cooling/exhaust.html) and [44620AC780 front assembly photographs](https://www.subarupartsdeal.com/parts/subaru-converter-complete-front~44620ac780.html) informed the exterior of the crossover, heat shield and front converter. The revised crossover clears the lowered pump. The sensor tips, cable retainers, welds, formed heat shield and converter section are individually modelled. A bent stay ties the outlet to the right head. Its path and fasteners are estimates. The visible geometry stops at the three-bolt outlet. The thermal and sound models extend downstream to the muffler and the illustrated rear outlet.

| Cylinder | Modeled flange to final merge | Modeled port and runner path | Reference travel at 520 m/s |
| --- | ---: | ---: | ---: |
| 1 | 610 mm | 691 mm | 1.33 ms |
| 2 | 520 mm | 600 mm | 1.15 ms |
| 3 | 671 mm | 752 mm | 1.45 ms |
| 4 | 633 mm | 714 mm | 1.37 ms |

### How the sound is built

- **Combustion.** The crank integrator sends timestamped events in firing order 1–3–2–4. For each fuelled firing, the pressure model calculates the maximum pressure rise near top dead centre, peak angle and pressure at the last whole degree up to exhaust valve opening. These shape the block impact and the stored charge released at that cylinder’s exhaust valve. A skipped firing creates no combustion pulse. Valve motion, pumping and the rotating drive remain audible on overrun.
- **Intake and drive.** The head ports and intake runners give paths of about 0.38–0.39 m from valve to runner bell. These determine intake delays and the average quarter-wave frequency. The throttle changes the rush of air and the contribution of the plenum. The starter uses the modeled ring gear and pinion. The alternator uses the belt drive ratio.
- **Exhaust.** Each cylinder uses a fractional delay based on the curves above, plus 0.83 ms for the onset of the pressure pulse. Each pipe section uses [the ideal gas sound speed relation](https://www.grc.nasa.gov/www/k-12/VirtualAero/BottleRocket/airplane/snddrv508.html) with an assumed gas constant of 289 J/(kg·K). The primary, mid-pipe and rear temperatures come from the same thermal model as the instruments. Cold gas starts at ambient temperature. Propagation speed changes during warm-up. Surface tint on the 3D exhaust stays fixed.
- **Downstream path.** The [2012 Impreza wagon parts diagram](https://www.subarupartsdeal.com/parts-list/2012-subaru-impreza-wagon/engine_mounting_cooling/exhaust.html) shows the rest of the assembly. The synthesizer estimates effective runs of 2.02 m and 0.71 m, with catalyst losses, partial reflections, a chambered muffler and an inverted reflection at the open outlet. Filters approximate [frequency-dependent attenuation](https://doc.comsol.com/6.4/doc/com.comsol.help.models.mph.automotive_muffler/automotive_muffler.html). Turbulence at the tip follows the pulse envelope and engine speed.
- **Listening position.** The engine bay combines close mechanical sound and intake with a distant tailpipe. The cabin emphasizes body resonances and attenuates high frequencies. The tailpipe includes a quieter delayed engine. Fades and stereo reflections smooth the transitions.

### Listening reference and limits

A [stock GP7 FB20 exhaust recording](https://www.youtube.com/watch?v=CEjUwubjXPQ) and the [owner’s description of the rev range](https://minkara.carview.co.jp/userid/956048/car/1531576/6544040/parts.aspx) guided the balance of idle pulses and upper-frequency texture at higher speeds. The comparison used listening and relative frequency content in short windows. The recording is from a different market and lacks a synchronized rpm log and calibrated sound levels. No part of it is embedded in the simulator or preview.

Temperatures, acoustic lengths behind the collector, reflections, cabin response, resonances and microphone positions are estimates. Matching a specific car would require simultaneous rpm, load and microphone recordings at known positions. The model does not predict real sound pressure levels.

## Model limits

- The supplied photographs show different external plumbing. The simulator retains its naturally aspirated layout. The hose paths, wiring, stamped markings, hidden exhaust bends, runner pairing and cross sections are approximations. The converter cells are enlarged for legibility. The illustrations and tests describe the simulated geometry.

- [Subaru’s 2012 Impreza specifications](https://www.subaru.ca/content/7907/media/general/download/nyas/docs/2012subaruimprezaspecs.pdf#page=1) supply the two rated output targets. The 148 hp rating is approximately 150 metric horsepower (PS). Intermediate torque, inertia, friction, cam maps and throttle response are modeled estimates. The 6,500 rpm limiter retains the original simulator’s threshold.
- The pressure trace uses heat release scaled to the engine’s indicated work. It illustrates the current cycle and is not independently measured cylinder pressure.
- [Subaru bulletin 02-146-13](https://static.nhtsa.gov/odi/tsbs/2013/SB-10068628-0699.pdf#page=1) identifies roller rockers and pivots. The fork, pivot, roller, lobe profiles and 9 mm lift are estimates. The cam perimeter follows the modeled roller path. The springs compress by changing active coil pitch and the model assumes rolling contact without slip.
- The raised piston crown is a design choice to reconcile the modeled chamber with the nominal compression ratio. The volume calculation estimates spark plug displacement and the crevice above the first ring. The casting, port shapes, coolant windows, covers, accessory positions, fastener dimensions, chain pitch and tooth counts are illustrative. No factory CAD or measured clearance data was available. Do not use these numbers to machine or service an engine.
- The cutaway uses stepped section planes to retain the moving pieces. The coloured port surfaces and valve-gated tracers illustrate routing and direction. They do not calculate fluid velocities, pressure losses or heat transfer. The parts display counts meshes and instances, including grouped geometry.
