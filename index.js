const express = require('express');
const app = express();
const cors = require('cors');
const jwt = require('jsonwebtoken');
const Stripe = require("stripe");
require('dotenv').config();
const port = process.env.PORT || 5000;

// middleware
app.use(cors());
app.use(express.json());

const stripe = Stripe(process.env.STRIPE_SECRET_KEY);

// jwt middleware
const verifyJWT = (req, res, next) => {
    const authorization = req.headers.authorization;
    if (!authorization) {
        return res.status(401).send({ error: true, message: 'unauthorized access' })
    }
    // bearer token
    const token = authorization.split(' ')[1];

    jwt.verify(token, process.env.ACCESS_TOKEN_SECRET, (err, decoded) => {
        if (err) {
            return res.status(401).send({ error: true, message: 'unauthorized access' })
        }
        req.decoded = decoded
        next()
    })
}

const { MongoClient, ServerApiVersion, ObjectId } = require('mongodb');
const uri = `mongodb+srv://${process.env.DB_USER}:${process.env.DB_PASS}@bookshelfcluster.p3s31ub.mongodb.net/?appName=bookshelfCluster`;

// Create a MongoClient with a MongoClientOptions object to set the Stable API version
const client = new MongoClient(uri, {
    serverApi: {
        version: ServerApiVersion.v1,
        strict: true,
        deprecationErrors: true,
    }
});

async function run() {
    try {
        // Connect the client to the server	(optional starting in v4.7)
        // await client.connect();


        const classesCollection = client.db("Language_Mastery").collection("classes")
        const instructorsCollection = client.db("Language_Mastery").collection("instructors")
        const usersCollection = client.db("Language_Mastery").collection("users")
        const cartCollection = client.db("Language_Mastery").collection("cart")
        const instructorsRequirementsCollection = client.db("Language_Mastery").collection("instructor-requirements")
        const paymentsCollection = client.db("Language_Mastery").collection("payments");

        app.post('/jwt', (req, res) => {
            const user = req.body;
            const token = jwt.sign(user, process.env.ACCESS_TOKEN_SECRET, { expiresIn: '1h' });
            res.send({ token })
        })

        const verifyAdmin = async (req, res, next) => {
            const email = req.decoded.email;
            const query = { email: email }
            const user = await usersCollection.findOne(query);
            if (user?.type !== 'admin') {
                return res.status(403).send({ error: true, message: 'forbidden access' });
            }
            next();
        }

        // app.post('/classes', async (req, res) => {
        //     const singleClass = req.body;
        //     const result = await classesCollection.insertOne(singleClass);
        //     res.send(result);
        // })

        // Payment
        app.post("/create-payment-intent", verifyJWT, async (req, res) => {
            const { price } = req.body;

            const amount = Math.round(parseFloat(price) * 100);

            try {
                const paymentIntent = await stripe.paymentIntents.create({
                    amount,
                    currency: "bdt",
                    payment_method_types: ["card"],
                });

                res.send({
                    clientSecret: paymentIntent.client_secret,
                });
            } catch (error) {
                console.log(error);

                res.status(500).send({
                    error: true,
                    message: error.message,
                });
            }
        });

        // Payment

        app.get('/classes', async (req, res) => {
            const result = await classesCollection.find().toArray();
            res.send(result);
        })
        app.put('/classes/:id', async (req, res) => {
            const id = req.params.id;
            const filter = { _id: new ObjectId(id) };
            const options = { upsert: true };
            const updatedClasses = req.body;
            const classes = {
                $set: {
                    available_seats: updatedClasses.available_seats,
                    total_student: updatedClasses.total_student
                }
            }
            const result = await classesCollection.updateOne(filter, classes, options);
            res.send(result);
        })

        app.post('/instructors', async (req, res) => {
            const instructor = req.body;
            const result = await instructorsCollection.insertOne(instructor);
            res.send(result);
        })

        app.get('/instructors', async (req, res) => {
            const result = await instructorsCollection.find().toArray();
            res.send(result);
        })

        app.post('/instructors_requirements', async (req, res) => {
            const instructor = req.body;
            const result = await instructorsRequirementsCollection.insertOne(instructor);
            res.send(result);
        })

        app.get('/instructors_requirements', verifyJWT, async (req, res) => {
            const result = await instructorsRequirementsCollection.find().toArray();
            res.send(result);
        })

        // app.delete('/instructors_requirements/:id', async (req, res) => {
        //     const id = req.params.id;
        //     const query = { _id: new ObjectId(id) };
        //     const result = instructorsRequirementsCollection.deleteOne(query);
        //     res.send(result);
        // })
        app.patch("/approve_class/:id", async (req, res) => {
            try {

                const id = req.params.id;

                // Find the requested class
                const classData = await instructorsRequirementsCollection.findOne({
                    _id: new ObjectId(id),
                });

                if (!classData) {
                    return res.status(404).send({
                        success: false,
                        message: "Class not found",
                    });
                }

                // Prevent duplicate insertion
                const alreadyExists = await classesCollection.findOne({
                    requirementId: id,
                });

                if (!alreadyExists) {

                    const approvedClass = {
                        requirementId: id,

                        language_name: classData.language_name,
                        country_name: classData.country_name,
                        instructor_name: classData.instructor_name,

                        photo: classData.photo,

                        price: Number(classData.price),

                        total_student: Number(classData.total_student) || 0,

                        available_seats: Number(classData.available_seats),

                        total_seats: Number(classData.total_seats),

                        createdAt: new Date(),
                    };

                    await classesCollection.insertOne(approvedClass);
                }

                // Update approval status
                const result = await instructorsRequirementsCollection.updateOne(
                    {
                        _id: new ObjectId(id),
                    },
                    {
                        $set: {
                            status: "approved",
                            feedback: "",
                        },
                    }
                );

                res.send({
                    success: true,
                    modifiedCount: result.modifiedCount,
                });

            } catch (error) {

                console.error(error);

                res.status(500).send({
                    success: false,
                    message: error.message,
                });

            }
        });


        app.patch("/deny_class/:id", async (req, res) => {

            const id = req.params.id;

            const { feedback } = req.body;

            const filter = {
                _id: new ObjectId(id),
            };

            const updateDoc = {

                $set: {

                    status: "denied",

                    feedback,

                },

            };

            const result =
                await instructorsRequirementsCollection.updateOne(
                    filter,
                    updateDoc
                );

            res.send(result);

        });
        app.patch("/class_feedback/:id", async (req, res) => {

            const id = req.params.id;

            const { feedback } = req.body;

            const filter = {
                _id: new ObjectId(id),
            };

            const updateDoc = {

                $set: {
                    feedback,
                },

            };

            const result =
                await instructorsRequirementsCollection.updateOne(
                    filter,
                    updateDoc
                );

            res.send(result);

        });

        app.get("/my_classes", verifyJWT, async (req, res) => {

            const email = req.query.email;

            if (req.decoded.email !== email) {

                return res.status(403).send({
                    message: "Forbidden",
                });

            }

            const result =
                await instructorsRequirementsCollection.find({
                    email: email,
                }).toArray();

            res.send(result);

        });



        app.post('/users', async (req, res) => {
            const user = req.body;
            const result = await usersCollection.insertOne(user);
            res.send(result);
        })

        app.get('/users', verifyJWT, verifyAdmin, async (req, res) => {
            const result = await usersCollection.find().toArray();
            res.send(result);
        })

        app.get('/users/admin/:email', verifyJWT, async (req, res) => {
            const email = req.params.email;

            if (req.decoded.email !== email) {
                res.send({ admin: false })
            }

            const query = { email: email }
            const user = await usersCollection.findOne(query)
            const result = { admin: user?.type === 'admin' }
            res.send(result);
        })
        app.get('/users/:email', verifyJWT, async (req, res) => {
            const email = req.params.email;

            if (req.decoded.email !== email) {
                return res.status(403).send({
                    error: true,
                    message: 'Forbidden Access'
                });
            }

            const user = await usersCollection.findOne({ email });

            res.send(user);
        });
        app.patch('/users/admin/:id', async (req, res) => {
            const id = req.params.id;
            const filter = { _id: new ObjectId(id) };
            const updateDoc = {
                $set: {
                    type: 'admin'
                }
            }
            const result = await usersCollection.updateOne(filter, updateDoc);
            res.send(result)
        })
        app.patch('/users/instructor/:id', async (req, res) => {
            const id = req.params.id;
            const filter = { _id: new ObjectId(id) };
            const updateDoc = {
                $set: {
                    type: 'instructor'
                }
            }
            const result = await usersCollection.updateOne(filter, updateDoc);
            res.send(result)
        })

        app.get('/users/instructor/:email', verifyJWT, async (req, res) => {
            const email = req.params.email;

            if (req.decoded.email !== email) {
                res.send({ instructor: false })
            }

            const query = { email: email }
            const user = await usersCollection.findOne(query)
            const result = { instructor: user?.type === 'instructor' }
            res.send(result);
        })

        app.post('/cart', async (req, res) => {
            const item = req.body;
            const result = await cartCollection.insertOne(item);
            res.send(result);
        })
        app.get('/cart', verifyJWT, async (req, res) => {
            const email = req.query.email;
            if (!email) {
                res.send([])
            }
            const decodedEmail = req.decoded.email;
            if (email !== decodedEmail) {
                return res.status(403).send({ error: true, message: 'Forbidden Access' })
            }

            const query = { user_email: email }
            const result = await cartCollection.find(query).toArray();
            res.send(result);
        })

        app.get("/cart/:id", verifyJWT, async (req, res) => {

            const id = req.params.id;

            const item = await cartCollection.findOne({
                _id: new ObjectId(id)
            });

            res.send(item);

        });

        app.delete('/cart/:id', async (req, res) => {
            const id = req.params.id;
            const query = { _id: new ObjectId(id) };
            const result = cartCollection.deleteOne(query);
            res.send(result);
        })

        app.get("/payments", verifyJWT, async (req, res) => {

            const email = req.query.email;

            // Security Check
            if (req.decoded.email !== email) {
                return res.status(403).send({
                    success: false,
                    message: "Forbidden Access",
                });
            }

            const query = {
                user_email: email,
            };

            const result = await paymentsCollection
                .find(query)
                .sort({ paymentTime: -1 })
                .toArray();

            res.send(result);

        });


        app.post("/payments", verifyJWT, async (req, res) => {
            try {

                const payment = req.body;
                console.log(payment)

                if (req.decoded.email !== payment.user_email) {
                    return res.status(403).send({
                        success: false,
                        message: "Forbidden access",
                    });
                }
                // Save Payment
                const paymentResult =
                    await paymentsCollection.insertOne(payment);

                // Delete Cart Item
                await cartCollection.deleteOne({
                    _id: new ObjectId(payment.cartId),
                });

                // Update Class
                const currentClass =
                    await classesCollection.findOne({
                        _id: new ObjectId(payment.class_id),
                    });

                if (!currentClass) {
                    return res.status(404).send({
                        success: false,
                        message: "Class not found",
                    });
                }

                await classesCollection.updateOne(
                    {
                        _id: new ObjectId(payment.class_id),
                    },
                    {
                        $inc: {
                            available_seats: -1,
                            total_student: 1,
                        },
                    }
                );

                res.send({
                    success: true,
                    insertedId: paymentResult.insertedId,
                });


                app.get("/payment_history", verifyJWT, async (req, res) => {
                    const email = req.query.email;
                    if (req.decoded.email !== email) {
                        return res.status(403).send({
                            message: "Forbidden Access"
                        })
                    }
                    const result = await paymentsCollection.find({ user_email: email }).sort({ paymentTime: -1 }).toArray();
                    res.send(result);
                })

                app.get("/my_classes", verifyJWT, async (req, res) => {

                    const email = req.query.email;

                    if (email !== req.decoded.email) {
                        return res.status(403).send({
                            message: "Forbidden",
                        });
                    }

                    const result = await instructorsRequirementsCollection
                        .find({
                            instructor_email: email,
                        })
                        .toArray();

                    res.send(result);

                });


            } catch (error) {

                console.log(error);

                res.status(500).send({
                    success: false,
                    message: "Payment failed",
                });

            }
        });

        app.patch('/users/role/:email', verifyJWT, async (req, res) => {
            const email = req.params.email;
            const { role } = req.body;

            if (!["admin", "instructor", "student"].includes(role)) {
                return res.status(400).send({
                    success: false,
                    message: "Invalid role",
                });
            }

            const result = await usersCollection.updateOne(
                { email: email },
                {
                    $set: {
                        type: role,
                    },
                }
            );

            res.send(result);
        });


        // Send a ping to confirm a successful connection
        await client.db("admin").command({ ping: 1 });
        console.log("Pinged your deployment. You successfully connected to MongoDB!");
    } finally {
        // Ensures that the client will close when you finish/error
        // await client.close();
    }
}
run().catch(console.dir);





app.get('/', (req, res) => {
    res.send("Language Mastery is Running")
})

app.listen(port, () => {
    console.log(`Language is running on Port: ${port}`);
})